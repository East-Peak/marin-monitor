<script lang="ts">
	import '../app.css';
	import '$lib/fonts/outfit.css';
	import { inject } from '@vercel/analytics';
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { track, watchClicks } from '$lib/analytics';

	inject({ mode: 'auto' });

	// Once per page: a new query on the same path (the map, the camera viewer) is not another view.
	afterNavigate(({ from, to }) => {
		if (to && from?.url?.pathname !== to.url?.pathname) track('$pageview');
	});
	onMount(watchClicks);

	interface Props {
		children: import('svelte').Snippet;
	}

	let { children }: Props = $props();
</script>

<div class="min-h-screen bg-bg text-text-primary">
	{@render children()}
</div>
