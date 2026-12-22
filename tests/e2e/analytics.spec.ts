import { expect, test, type Page } from '@playwright/test';

/**
 * Product analytics (src/lib/analytics), against its own server with a fake key. `/ingest` is
 * intercepted and nothing leaves the machine: every other outside request is aborted.
 */
type Sent = { event: string; properties: Record<string, unknown> };

/** A basemap with nothing on it: enough for the map to load without an outside service. */
const BASEMAP = {
	version: 8,
	glyphs: 'https://basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf',
	sources: {},
	layers: [{ id: 'ground', type: 'background' }]
};

async function open(
	page: Page,
	path: string,
	collector: 'up' | 'blocked' = 'up',
	ready = '[data-hydrated="true"]'
) {
	const sent: Sent[] = [];
	const errors: Error[] = [];
	const headers: Record<string, string>[] = [];
	page.on('pageerror', (e) => errors.push(e));
	await page.context().route(
		(url) => url.hostname !== 'localhost',
		(r) => r.abort()
	);
	// Every read fails, so the failing panels are on screen.
	await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: 'stubbed' }));
	await page.route('**/ingest/**', async (r) => {
		sent.push(r.request().postDataJSON() as Sent);
		headers.push(await r.request().allHeaders());
		return collector === 'up' ? r.fulfill({ status: 200, body: '{}' }) : r.abort();
	});
	await page.goto(path);
	await expect(page.locator(ready).first()).toBeVisible();
	return {
		sent,
		errors,
		/** What the browser itself added to each request. */
		headers,
		/** Actions only: what a person did. */
		actions: () => sent.filter((s) => s.event !== '$pageview' && s.event !== 'data_error_shown'),
		views: () => sent.filter((s) => s.event === '$pageview')
	};
}

const marked = '/?analytics_test=1';
const names = (list: Sent[]) => list.map((s) => s.event);

async function pickTown(page: Page, name: string) {
	await page.locator('.picker-trigger').click();
	await page.getByRole('option', { name }).click();
}

test('one pageview per navigation, and no query or fragment in any payload', async ({ page }) => {
	const log = await open(page, '/?analytics_test=1&utm_source=secret#news');
	await expect.poll(() => log.views().length).toBe(1);
	await page.locator('.v2-map-explore').click();
	await expect(page).toHaveURL(/\/map/);
	await expect.poll(() => log.views().length).toBe(2);
	await page.getByRole('link', { name: '← Dashboard' }).click();
	await expect.poll(() => log.views().length).toBe(3);
	await page.waitForTimeout(500);
	expect(log.views().map((v) => v.properties.$pathname)).toEqual(['/', '/map', '/']);
	expect(names(log.actions())).toEqual(['map_opened']);
	expect(log.actions()[0].properties.from).toBe('explore_link');
	for (const { properties } of log.sent) {
		expect(properties).toMatchObject({ test: true, env: 'local', $process_person_profile: false });
		expect(String(properties.$current_url)).not.toMatch(/[?#]/);
	}
	expect(JSON.stringify(log.sent)).not.toContain('secret');
});

test('one event for each deliberate action', async ({ page }) => {
	const log = await open(page, marked);
	const next = async (
		act: () => Promise<unknown>,
		event: string,
		props: Record<string, unknown>
	) => {
		const before = log.actions().length;
		await act();
		await expect.poll(() => log.actions().length).toBeGreaterThan(before);
		await page.waitForTimeout(200);
		expect(
			log
				.actions()
				.slice(before)
				.map((a) => a.event)
		).toEqual([event]);
		expect(log.actions().at(-1)!.properties).toMatchObject(props);
	};
	await next(() => pickTown(page, 'Ross'), 'town_selected', { town: 'ross', via: 'picker' });
	const settings = page.getByRole('button', { name: 'Dashboard settings' });
	await settings.click();
	await next(() => page.getByRole('radio', { name: 'Light' }).check(), 'settings_changed', {
		setting: 'theme',
		theme: 'light'
	});
	await settings.click();
	await next(() => page.locator('[data-camera-id]').first().click(), 'camera_opened', {
		from: 'tile'
	});
	await page.getByRole('button', { name: 'Close' }).click();
	await page.locator('.v2-map-canvas').getByRole('button', { name: 'Layers' }).click();
	await next(
		() => page.getByRole('checkbox', { name: /Earthquakes/ }).click(),
		'map_layer_toggled',
		{ layer: 'earthquakes', on: false }
	);
	await page.keyboard.press('Escape');
	await next(() => page.locator('[data-ga-foot] a').first().click(), 'outbound_link_clicked', {
		section: 'getting-around'
	});
	expect(JSON.stringify(log.sent)).not.toMatch(/headline|lat"|lon"/);
	expect(log.errors).toEqual([]);
});

test('a phone section opened and closed is two events', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const log = await open(page, marked);
	const toggle = page.locator('[data-section-toggle="news"]');
	await toggle.click();
	await toggle.click();
	await expect.poll(() => log.actions().map((a) => a.properties.open)).toEqual([true, false]);
});

test('the Cost pages count a household and an opened line', async ({ page }) => {
	const log = await open(page, marked.replace('/', '/cost'), 'up', '[data-town-link]');
	// The page is drawn by the server: wait for its scripts, which do the counting.
	await expect.poll(() => log.views().length).toBe(1);
	await page.waitForLoadState('networkidle');
	await page.locator('[data-town-link]').first().click();
	await expect(page).toHaveURL(/\/cost\/./);
	await expect.poll(() => log.views().length).toBe(2);
	await page.locator('details[data-line] summary').first().click();
	await page.locator('details[data-line] summary').first().click();
	await expect
		.poll(() => names(log.actions()))
		.toEqual(['cost_household_opened', 'cost_line_opened']);
});

test('picking another household counts, pressing the one shown does not', async ({ page }) => {
	const log = await open(page, marked);
	// The card's households come from the server's seed; the last route added wins.
	await page.route('**/api/data/lifestyle*', (r) => r.continue());
	await page.reload();
	const card = page.locator('[data-card="lifestyle"]');
	await card.locator('button[aria-pressed="true"]').click();
	const other = card.locator('button[aria-pressed="false"]').first();
	const town = await other.getAttribute('data-town');
	await other.click();
	await card.locator(`button[data-town="${town}"]`).click();
	await page.waitForTimeout(500);
	expect(log.actions().map((a) => [a.event, a.properties.household])).toEqual([
		['cost_household_opened', town]
	]);
});

test('a failing panel is reported once', async ({ page }) => {
	const log = await open(page, marked);
	const panels = () =>
		log.sent.filter((s) => s.event === 'data_error_shown').map((s) => s.properties.panel);
	await expect.poll(() => panels().length).toBeGreaterThan(0);
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await page.waitForTimeout(1000);
	expect(new Set(panels()).size).toBe(panels().length);
});

test('restored choices, refreshes and timers are nobody’s actions', async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('mm_town', 'ross');
		localStorage.setItem(
			'mm_sections_v2',
			JSON.stringify({
				open: { news: true, outdoors: true },
				layers: { earthquakes: false, news: false, gas: true },
				more: { wire: true }
			})
		);
	});
	await page.clock.install({ time: new Date('2026-12-21T20:00:00Z') });
	const log = await open(page, '/?analytics_test=1&town=ross&cam=alert-bolinas');
	await page.clock.runFor(20 * 60_000);
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await page.clock.runFor(60_000);
	expect(log.views()).toHaveLength(1);
	expect(log.actions()).toEqual([]);
});

test('/tv sends its pageview, marked tv, and no action', async ({ page }) => {
	await page.clock.install({ time: new Date('2026-12-21T20:00:00Z') });
	const sent: Sent[] = [];
	await page.context().route(
		(url) => url.hostname !== 'localhost',
		(r) => r.abort()
	);
	await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: 'stubbed' }));
	await page.route('**/ingest/**', (r) => {
		sent.push(r.request().postDataJSON() as Sent);
		return r.fulfill({ status: 200, body: '{}' });
	});
	await page.goto('/tv?analytics_test=1');
	await expect.poll(() => sent.length).toBe(1);
	await page.clock.runFor(5 * 60_000);
	await page.mouse.click(10, 10);
	await page.clock.runFor(1000);
	expect(sent.map((s) => [s.event, s.properties.display])).toEqual([['$pageview', 'tv']]);
});

test('nothing is sent by an unmarked automated browser', async ({ page }) => {
	const log = await open(page, '/');
	await pickTown(page, 'Ross');
	await page.waitForTimeout(1000);
	expect(log.sent).toEqual([]);
});

for (const signal of ['doNotTrack', 'globalPrivacyControl']) {
	test(`nothing is sent or stored under ${signal}`, async ({ page }) => {
		await page.addInitScript((name) => {
			Object.defineProperty(navigator, name, { get: () => (name === 'doNotTrack' ? '1' : true) });
		}, signal);
		const log = await open(page, marked);
		await pickTown(page, 'Ross');
		await page.waitForTimeout(1000);
		expect(log.sent).toEqual([]);
		expect(await page.evaluate(() => Object.keys(localStorage))).not.toContain('mm_analytics_id');
	});
}

test('test mode marks events with storage blocked', async ({ page }) => {
	await page.addInitScript(() => {
		Object.defineProperty(window, 'localStorage', {
			get: () => {
				throw new DOMException('blocked', 'SecurityError');
			}
		});
	});
	const log = await open(page, marked);
	await pickTown(page, 'Ross');
	await expect.poll(() => names(log.actions())).toEqual(['town_selected']);
	for (const { properties } of log.sent) expect(properties.test).toBe(true);
});

test('nothing is sent without a key', async ({ page }) => {
	const log = await open(page, 'http://localhost:4173/?analytics_test=1');
	await pickTown(page, 'Ross');
	await page.waitForTimeout(1000);
	expect(log.sent).toEqual([]);
});

test('the page works with the collector blocked', async ({ page }) => {
	const log = await open(page, marked, 'blocked');
	await pickTown(page, 'Ross');
	await expect(page.locator('.picker-label')).toHaveText('Ross');
	await expect.poll(() => log.sent.length).toBeGreaterThan(0);
	expect(log.errors).toEqual([]);
});

test('a map item picked from the list sends its layer only', async ({ page }) => {
	const quake = {
		id: 'nc1',
		properties: { mag: 3.1, place: '4 km W of Ross, CA', time: Date.now() - 3_600_000, url: '' },
		geometry: { coordinates: [-122.6, 37.97, 5] }
	};
	const log = await open(page, marked.replace('/', '/map'));
	// The map needs a basemap to report what is in view; the last route added wins.
	await page.route(/basemaps\.cartocdn\.com\/fonts\//, (r) => r.fulfill({ body: '' }));
	await page.route(/basemaps\.cartocdn\.com\/gl\/.*style\.json/, (r) =>
		r.fulfill({ json: BASEMAP })
	);
	await page.route(/earthquake\.usgs\.gov/, (r) => r.fulfill({ json: { features: [quake] } }));
	await page.reload();
	await page.locator('[data-in-view-row]').first().click();
	await expect.poll(() => names(log.actions())).toEqual(['map_item_selected']);
	expect(log.actions()[0].properties).toMatchObject({ layer: 'quake', via: 'list' });
	expect(JSON.stringify(log.actions())).not.toMatch(/122\.6|37\.97|km W|nc1/);
	// The item is now in the page's own address; no request may carry that, in any header.
	await expect(page).toHaveURL(/nc1/);
	const before = log.headers.length;
	await page.getByRole('link', { name: '← Dashboard' }).click();
	await expect.poll(() => log.headers.length).toBeGreaterThan(before);
	for (const sent of log.headers) {
		expect(sent).not.toHaveProperty('referer');
		expect(sent).not.toHaveProperty('cookie');
		expect(JSON.stringify(sent)).not.toMatch(/nc1|37\.97|analytics_test/);
	}
});
