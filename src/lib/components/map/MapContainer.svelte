<script lang="ts">
	import { onMount, onDestroy, setContext } from 'svelte';
	import { get, writable } from 'svelte/store';
	import type { Snippet } from 'svelte';
	import type { Map as MapLibreMap } from 'maplibre-gl';
	import { fitMarinOverview } from './map-overview';
	import { MAP_DEFAULT } from '$lib/config';
	import { settings } from '$lib/stores';
	import type { ThemeMode } from '$lib/stores/settings';

	interface Props {
		children?: Snippet;
		/** Open on this camera instead of the county fit (/map's URL view, MAPX3). Read once. */
		initialView?: { zoom: number; lat: number; lng: number } | null;
		/** The map cannot draw: no WebGL2, or its first style would not load. Slow is not failed. */
		onfail?: () => void;
	}

	let { children, initialView = null, onfail }: Props = $props();

	let container: HTMLDivElement;
	let map: MapLibreMap | null = $state(null);
	const mapReady = writable(false);
	let currentMapStyle = '';
	let unsubscribeTheme: (() => void) | null = null;

	function getMapStyleUrl(theme: ThemeMode): string {
		return theme === 'light'
			? 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json'
			: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
	}

	// Expose map instance to child components via context
	setContext('maplibre-map', {
		getMap: () => map,
		mapReady
	});

	async function start() {
		// Dynamic import to avoid SSR issues with WebGL
		const maplibregl = await import('maplibre-gl');
		// MapLibre 6 cannot find its worker under a bundler on its own. Its guide says ?worker&url, but
		// that minifies the shipped file a second time and Vite 6's esbuild drops a declaration ("e is
		// not defined", blank map). The file has no imports, so ?url serves it exactly as shipped.
		const { default: workerUrl } = await import('maplibre-gl/dist/maplibre-gl-worker.mjs?url');
		maplibregl.setWorkerUrl(workerUrl);
		const initialTheme = get(settings).theme;
		currentMapStyle = getMapStyleUrl(initialTheme);

		const view = initialView;
		map = new maplibregl.Map({
			container,
			style: currentMapStyle,
			center: view ? [view.lng, view.lat] : [MAP_DEFAULT.center.lon, MAP_DEFAULT.center.lat],
			zoom: view?.zoom ?? MAP_DEFAULT.zoom,
			minZoom: MAP_DEFAULT.minZoom,
			maxZoom: MAP_DEFAULT.maxZoom,
			attributionControl: false
		});

		map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

		map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

		let styled = false;
		map.once('style.load', () => (styled = true));
		map.on('error', ({ error }) => {
			// Listening replaces MapLibre's own console report.
			console.error(error);
			// Before the first style is in, it is the style that failed: not a tile or a later theme.
			if (!styled) onfail?.();
		});

		map.on('load', () => {
			if (map && !view) fitMarinOverview(map, 0);
			mapReady.set(true);
		});

		unsubscribeTheme = settings.subscribe(($settings) => {
			if (!map) return;
			const nextStyle = getMapStyleUrl($settings.theme);
			if (nextStyle === currentMapStyle) return;
			currentMapStyle = nextStyle;
			map.setStyle(nextStyle);
		});
	}

	onMount(() => {
		start().catch((err: unknown) => {
			console.error(err);
			onfail?.();
		});
	});

	onDestroy(() => {
		unsubscribeTheme?.();
		if (map) {
			map.remove();
			map = null;
		}
	});
</script>

<div class="map-wrapper" bind:this={container}>
	{#if children}
		{@render children()}
	{/if}
</div>

<style>
	.map-wrapper {
		width: 100%;
		height: 100%;
		position: relative;
	}

	.map-wrapper :global(.maplibregl-ctrl-attrib) {
		background: color-mix(in srgb, var(--surface) 82%, transparent) !important;
		color: var(--text-muted) !important;
		font-size: 0.55rem !important;
	}

	.map-wrapper :global(.maplibregl-ctrl-attrib a) {
		color: var(--text-dim) !important;
	}

	.map-wrapper :global(.maplibregl-ctrl-group) {
		background: var(--surface) !important;
		border: 1px solid var(--border) !important;
	}

	.map-wrapper :global(.maplibregl-ctrl-group button) {
		width: 26px !important;
		height: 26px !important;
	}
	/* Touch: the zoom buttons sit edge to edge, so each is a full 44 px target (MOBILE1). */
	@media (pointer: coarse) {
		.map-wrapper :global(.maplibregl-ctrl-group button) {
			width: 44px !important;
			height: 44px !important;
		}
	}

	.map-wrapper :global(.maplibregl-ctrl-group button + button) {
		border-top: 1px solid var(--border) !important;
	}

	.map-wrapper :global(.maplibregl-ctrl-zoom-in .maplibregl-ctrl-icon),
	.map-wrapper :global(.maplibregl-ctrl-zoom-out .maplibregl-ctrl-icon) {
		filter: var(--map-control-icon-filter);
	}
</style>
