import { beforeAll, describe, expect, it } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';

// maplibre-gl's bundle creates its worker URL at import time; jsdom lacks createObjectURL.
beforeAll(() => {
	if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:stub';
	if (!window.URL.createObjectURL) window.URL.createObjectURL = () => 'blob:stub';
});

type Hits = Record<string, { properties: Record<string, unknown> }[]>;

/** A map whose click dispatch is MapLibre's own; only rendering is scripted. */
async function delegatingMap(hits: Hits): Promise<MapLibreMap & { click(): void }> {
	const maplibregl = await import('maplibre-gl');
	const map = Object.create(maplibregl.Map.prototype);
	map.getLayer = (id: string) => (id in hits ? { id } : undefined);
	map.getLayoutProperty = () => 'visible';
	map.queryRenderedFeatures = (_p: unknown, opts: { layers: string[] }) =>
		opts.layers.flatMap((layer) => hits[layer] ?? []);
	map.click = () => map.fire({ type: 'click', point: { x: 10, y: 10 }, originalEvent: {} });
	return map;
}

async function wire(hits: Hits) {
	const { bindLayerGroupClick, bindTownSelectionClick } = await import('./map-interactions');
	const map = await delegatingMap(hits);
	const calls: string[] = [];
	bindTownSelectionClick(map, (slug) => calls.push(`town:${slug}`));
	bindLayerGroupClick(map, ['news-pins-layer'], (e) =>
		calls.push(`pin:${e.features?.[0]?.properties?.id}`)
	);
	return { map, calls };
}

const TOWN = { 'towns-layer': [{ properties: { slug: 'novato' } }] };
const PIN = { 'news-pins-layer': [{ properties: { id: 'n1' } }] };

describe('map click priority (real MapLibre delegation)', () => {
	it('a pin over a town inspects the pin and never selects the town', async () => {
		const { map, calls } = await wire({ ...TOWN, ...PIN });
		map.click();
		expect(calls).toEqual(['pin:n1']);
	});
	it('a dot and the hit circle around it are one click', async () => {
		const { bindLayerGroupClick } = await import('./map-interactions');
		const station = [{ properties: { id: 'g1' } }];
		const map = await delegatingMap({
			'gas-stations-layer': station,
			'gas-stations-hit-layer': station
		});
		let calls = 0;
		bindLayerGroupClick(map, ['gas-stations-layer', 'gas-stations-hit-layer'], () => calls++);
		map.click();
		expect(calls).toBe(1);
	});
	it('any inspection target (e.g. a gas station) beats town selection', async () => {
		const { map, calls } = await wire({
			...TOWN,
			'gas-stations-layer': [{ properties: { id: 'g1' } }]
		});
		map.click();
		expect(calls).toEqual([]);
	});
	it('a bare town click still selects the town', async () => {
		const { map, calls } = await wire(TOWN);
		map.click();
		expect(calls).toEqual(['town:novato']);
	});
	it('a click on a town where its label overlaps its circle selects it once: a second would clear it', async () => {
		const { map, calls } = await wire({
			...TOWN,
			'towns-label': [{ properties: { slug: 'novato' } }]
		});
		map.click();
		expect(calls).toEqual(['town:novato']);
	});
	it('a hidden inspection layer does not block town selection', async () => {
		const { map, calls } = await wire({ ...TOWN, ...PIN });
		(map as unknown as { getLayoutProperty: (id: string) => string }).getLayoutProperty = (id) =>
			id === 'news-pins-layer' ? 'none' : 'visible';
		map.click();
		expect(calls).toEqual(['town:novato', 'pin:n1']); // the pin handler is MapLibre's; the town is no longer blocked
	});
});

describe('camera wedges are the lowest click priority (MAPX4)', () => {
	async function wireCams(hits: Hits) {
		const { bindCameraClick, bindLayerGroupClick, bindTownSelectionClick } =
			await import('./map-interactions');
		const map = await delegatingMap(hits);
		const calls: string[] = [];
		bindTownSelectionClick(map, (slug) => calls.push(`town:${slug}`));
		bindLayerGroupClick(map, ['gas-stations-layer'], (e) =>
			calls.push(`gas:${e.features?.[0]?.properties?.id}`)
		);
		bindCameraClick(map, (id) => calls.push(`cam:${id}`));
		return { map, calls };
	}
	const WEDGE = { 'camera-wedges-fill': [{ properties: { itemId: 'alert-tam-east' } }] };

	it('a bare wedge opens its camera', async () => {
		const { map, calls } = await wireCams(WEDGE);
		map.click();
		expect(calls).toEqual(['cam:alert-tam-east']);
	});
	it('a station under a wedge is the station, not the camera', async () => {
		const { map, calls } = await wireCams({
			...WEDGE,
			'gas-stations-layer': [{ properties: { id: 'g1' } }]
		});
		map.click();
		expect(calls).toEqual(['gas:g1']);
	});
	it('a town circle under a wedge still selects the town', async () => {
		const { map, calls } = await wireCams({ ...WEDGE, ...TOWN });
		map.click();
		expect(calls).toEqual(['town:novato']);
	});
	it("a camera's own pin opens it, whatever wedge it sits in", async () => {
		const { map, calls } = await wireCams({
			...WEDGE,
			'cameras-layer': [{ properties: { itemId: 'alert-tam-west' } }]
		});
		map.click();
		expect(calls).toEqual(['cam:alert-tam-west']);
	});
});

describe('a fire zone yields to a town circle, like a wedge', () => {
	async function wireZones(hits: Hits) {
		const { bindFireZoneClick, bindTownSelectionClick } = await import('./map-interactions');
		const map = await delegatingMap(hits);
		const calls: string[] = [];
		bindTownSelectionClick(map, (slug) => calls.push(`town:${slug}`));
		bindFireZoneClick(map, (e) => calls.push(`zone:${e.features?.[0]?.properties?.id}`));
		return { map, calls };
	}
	const ZONE = { 'fire-zones-layer': [{ properties: { id: 'fz1' } }] };

	it('a bare fire zone inspects the zone', async () => {
		const { map, calls } = await wireZones(ZONE);
		map.click();
		expect(calls).toEqual(['zone:fz1']);
	});
	it('a town circle in a fire zone selects the town alone, never both (Codex PR3 #1)', async () => {
		const { map, calls } = await wireZones({ ...ZONE, ...TOWN });
		map.click();
		expect(calls).toEqual(['town:novato']);
	});
});

describe('a story’s area halo is a low click priority, like a wedge (NEWSPIN2)', () => {
	async function wireAreas(hits: Hits) {
		const { bindCameraClick, bindLayerGroupClick, bindStoryPlaceClick, bindTownSelectionClick } =
			await import('./map-interactions');
		const map = await delegatingMap(hits);
		const calls: string[] = [];
		bindTownSelectionClick(map, (slug) => calls.push(`town:${slug}`));
		bindLayerGroupClick(map, ['gas-stations-layer'], (e) =>
			calls.push(`gas:${e.features?.[0]?.properties?.id}`)
		);
		bindCameraClick(map, (id) => calls.push(`cam:${id}`));
		bindStoryPlaceClick(map, (id) => calls.push(`story:${id}`));
		return { map, calls };
	}
	const HALO = { 'story-places-halo': [{ properties: { itemId: 'bay' } }] };

	it.each([
		['its halo', 'story-places-halo'],
		['its "(area)" label', 'story-places-label'],
		['a venue’s dot', 'story-places-dot']
	])('a click on %s opens the story', async (_name, layer) => {
		const { map, calls } = await wireAreas({ [layer]: [{ properties: { itemId: 'bay' } }] });
		map.click();
		expect(calls).toEqual(['story:bay']);
	});
	it('a town circle under a halo still selects the town', async () => {
		const { map, calls } = await wireAreas({ ...HALO, ...TOWN });
		map.click();
		expect(calls).toEqual(['town:novato']);
	});
	it('a station under a halo is the station', async () => {
		const { map, calls } = await wireAreas({
			...HALO,
			'gas-stations-layer': [{ properties: { id: 'g1' } }]
		});
		map.click();
		expect(calls).toEqual(['gas:g1']);
	});
	it('a landmark under a story’s place yields to the story (a placed area sits on its landmark)', async () => {
		const { clickHitsStoryPlace } = await import('./map-interactions');
		const at = { point: { x: 10, y: 10 } } as never;
		const landmarkOnly = await delegatingMap({
			'landmarks-layer': [{ properties: { name: 'Tomales Bay' } }]
		});
		expect(clickHitsStoryPlace(landmarkOnly, at)).toBe(false);
		const both = await delegatingMap({
			'landmarks-layer': [{ properties: { name: 'Tomales Bay' } }],
			'story-places-hit-layer': [{ properties: { itemId: 'bay' } }]
		});
		expect(clickHitsStoryPlace(both, at)).toBe(true);
	});
	it('a halo over a camera’s wedge is the story', async () => {
		const { map, calls } = await wireAreas({
			...HALO,
			'camera-wedges-fill': [{ properties: { itemId: 'alert-tam-east' } }]
		});
		map.click();
		expect(calls).toEqual(['story:bay']);
	});
});

describe('a click on empty map (CAMDESEL1)', () => {
	async function wireEmpty(hits: Hits) {
		const { bindEmptyClick } = await import('./map-interactions');
		const map = await delegatingMap(hits);
		const calls: string[] = [];
		bindEmptyClick(map, () => calls.push('empty'));
		return { map, calls };
	}

	it('a click on the basemap alone (land, water) is empty', async () => {
		const { map, calls } = await wireEmpty({ water: [{ properties: {} }] });
		map.click();
		expect(calls).toEqual(['empty']);
	});
	it.each([
		['a camera pin', 'cameras-layer'],
		['a wedge', 'camera-wedges-fill'],
		['a story’s area halo', 'story-places-halo'],
		['a data layer', 'gas-stations-layer'],
		['a news pin', 'news-pins-layer'],
		['a town dot', 'towns-layer'],
		['a Strava segment', 'strava-pins']
	])('%s under the click is not empty', async (_name, layer) => {
		const { map, calls } = await wireEmpty({ [layer]: [{ properties: { itemId: 'x' } }] });
		map.click();
		expect(calls).toEqual([]);
	});
	it('a hidden layer under the click does not count', async () => {
		const { map, calls } = await wireEmpty({ 'gas-stations-layer': [{ properties: {} }] });
		(map as unknown as { getLayoutProperty: () => string }).getLayoutProperty = () => 'none';
		map.click();
		expect(calls).toEqual(['empty']);
	});
});
