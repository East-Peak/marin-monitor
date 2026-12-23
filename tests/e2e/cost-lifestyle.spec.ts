import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { LIFESTYLE_NOW } from '../../playwright.config';
import { roleFontPx } from '../../src/lib/dashboard/type-roles';
import type { PricedLine } from '../../src/lib/lifestyle/model';
import { offerEnded } from '../../src/lib/lifestyle/price';
import { phoneHeight, stub } from './fixtures/v2-height';

/**
 * The Lifestyle Index's display (LIFE2), on its own preview with the flag on and the engine-written
 * seed (src/lib/server/lifestyle/fixture.test.ts): Larkspur complete, Mill Valley with stale
 * lines, Ross incomplete (its USDA groceries could not be read). Every number is the seed's own.
 */
test.skip(({ baseURL }) => baseURL?.startsWith('https://') ?? false, 'seeded');

interface SeedBudget {
	town: string;
	lines: PricedLine[];
	breakEven: { gross: number } | null;
}
const seed = JSON.parse(readFileSync('tests/e2e/fixtures/lifestyle-index.json', 'utf8')) as {
	current: { budgets: SeedBudget[] };
};
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const breakEven = (id: string) =>
	usd(seed.current.budgets.find((b) => b.town === id)!.breakEven!.gross);
/**
 * Mill Valley's lines the seed left stale, plus those priced from a cited figure whose own end has
 * passed by the seeded server's date.
 */
const millValleyStale = () =>
	seed.current.budgets
		.find((b) => b.town === 'millvalley')!
		.lines.filter(
			(l) =>
				l.availability === 'stale' ||
				l.inputs.some(
					(i) =>
						i.class === 'cited' &&
						i.availability === 'ok' &&
						i.validUntil !== undefined &&
						offerEnded(i.validUntil, new Date(LIFESTYLE_NOW))
				)
		).length;
const FICTION = 'fictional household · modelled spending';

/** Every other read fails fast; the Lifestyle Index is the seeded server's own. */
async function stubAllButLifestyle(page: Page) {
	await stub(page);
	await page.route('**/api/data/lifestyle', (r) => r.continue()); // later routes win
}

async function card(page: Page, phone: boolean) {
	await stubAllButLifestyle(page);
	await page.goto('/');
	await expect(page.locator('[data-layout="v2"][data-hydrated="true"]')).toBeVisible();
	if (phone) await page.locator('[data-section-toggle="cost"]').click();
	const c = page.locator('#cost [data-card="lifestyle"]');
	await expect(c.locator('[data-town]')).toHaveCount(3);
	return c;
}

for (const [label, viewport] of [
	['1440', { width: 1440, height: 900 }],
	['390', { width: 390, height: 844 }]
] as const) {
	test.describe(`at ${label}`, () => {
		test.use({ viewport });
		const phone = viewport.width < 768;

		test('the Cost card: picker, break-even, an incomplete household, the fiction label', async ({
			page
		}) => {
			const c = await card(page, phone);
			await expect(c.locator('[data-fiction]')).toHaveText(FICTION);
			// The old composite and its Marin Number are gone under the flag.
			await expect(page.locator('[data-card="composite"], [data-card="marin-number"]')).toHaveCount(
				0
			);

			await c.locator('[data-town="larkspur"]').click();
			await expect(c.locator('[data-town="larkspur"]')).toHaveAttribute('aria-pressed', 'true');
			await expect(c.locator('[data-break-even]')).toContainText(breakEven('larkspur'));
			// The month is the card's headline; break-even is its meta line.
			const hero = c.locator('[data-burn]');
			await expect(hero).toHaveAttribute('data-text-role', 'headline');
			await expect(hero).toHaveCSS('font-size', `${roleFontPx('headline', viewport.width)}px`);
			await expect(c.locator('[data-break-even]')).toHaveCSS(
				'font-size',
				`${roleFontPx('meta', viewport.width)}px`
			);
			await expect(c.locator('a[data-line]').first()).toContainText('tinned-fish shop');
			await expect(c.locator('[data-classes]')).toHaveCount(0);

			// No run in the seed priced every household on in-date reads: never a green dot.
			const st = c.locator('[data-card-source] [data-source-state]');
			await expect(st).not.toHaveClass(/\bok\b/);
			await expect(st).toContainText('no complete run on in-date reads yet');

			await c.locator('[data-town="mill-valley"]').click();
			await expect(c.locator('[data-break-even]')).toContainText(breakEven('millvalley'));
			await expect(c.locator('[data-card-source]')).toContainText(
				`${millValleyStale()} lines read stale`
			);

			await c.locator('[data-town="ross"]').click();
			await expect(c.locator('[data-incomplete]')).toHaveText('incomplete');
			await expect(c.locator('[data-break-even]')).toHaveCount(0);
			await expect(c).toContainText(
				'no break-even while Groceries (USDA Liberal plan) can’t be read'
			);

			await c.locator('[data-town="larkspur"]').click();
			await c.getByRole('link', { name: 'See all 40 lines →' }).click();
			await expect(page).toHaveURL(/\/cost\/larkspur$/);
		});

		test('the household page: break-even, a line’s input classes and sources', async ({ page }) => {
			await page.goto('/cost/larkspur');
			await expect(page.locator('[data-fiction]')).toHaveText(FICTION);
			await expect(page.locator('h1')).toHaveText('The Margin Calls of Larkspur');
			await expect(page.locator('[data-break-even]')).toContainText(breakEven('larkspur'));
			const pi = page.locator('details[data-line="larkspur.home.pi"]');
			await expect(pi.locator('summary [data-classes]')).toHaveAttribute(
				'data-classes',
				'cited persona'
			);
			await pi.locator('summary').click();
			const price = pi.locator('[data-input="price"]');
			await expect(price).toHaveAttribute('data-class', 'cited');
			await expect(price).toContainText('2024 Larkspur SFR median · 2,501,250');
			await expect(price.getByRole('link')).toHaveAttribute(
				'href',
				/^https:\/\/redfin-public-data/
			);
			await expect(price).toContainText('checked');
			// The market tracker carries its own provenance and is never called today’s.
			const tracker = page.locator('[data-market-tracker]');
			// Redfin's 3-month city median, read live (COSTDATA Q3): it says when we read it.
			await expect(tracker.locator('[data-classes]')).toHaveAttribute('data-classes', 'live');
			await expect(tracker).toContainText('all residential, Redfin');
			await expect(tracker.locator('[data-tracker-qualifier]')).toHaveText(
				'Context only: it never reprices this household’s home.'
			);
			await expect(tracker).toContainText('read');
			await expect(tracker).not.toContainText('Today');
			const rate = pi.locator('[data-input="ratePct"]');
			await expect(rate).toHaveAttribute('data-class', 'persona');
			// A live input says when its source saw it.
			const gas = page.locator('details[data-line="larkspur.car.suv.fuel"]');
			await gas.locator('summary').click();
			await expect(gas.locator('[data-class="live"]').first()).toContainText('read Oct');
			// The page fits the phone: no sideways scroll.
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - window.innerWidth
			);
			expect(overflow).toBeLessThanOrEqual(0);
		});

		test('the highlights: for scale on the household page, modelled marked, none when incomplete', async ({
			page
		}) => {
			await page.goto('/cost/larkspur');
			const hl = page.locator('[data-highlights]');
			const line = hl.locator('[data-highlight="lineVsMinimumWage:larkspur.biz"]');
			await expect(line).toContainText('tinned-fish shop');
			await expect(line).toContainText('minimum-wage take-homes');
			await expect(line.locator('[data-figure]')).toHaveText('3.2×');
			await expect(line.locator('[data-modelled]')).toHaveText('modelled');
			await expect(line.locator('[data-sources]')).toContainText('dir.ca.gov');
			// The seed's week before had gas at $5.90: a like-for-like mover, under the month (COSTX1).
			const movers = page.locator('[data-movers]');
			await expect(movers.locator('h2')).toHaveText('Since the previous comparable run');
			await expect(hl.locator('[data-highlight^="mover"]')).toHaveCount(0);
			const gas = movers.locator('[data-highlight="mover:larkspur.car.suv.fuel"]');
			await expect(gas).toContainText('since Oct 13');
			await expect(gas.locator('[data-figure]')).toHaveText('+$10/mo');
			await expect(hl.locator('[data-highlight="breakEvenVsMedian"]')).toContainText(
				'Marin’s median household income'
			);
			// Ross is incomplete in the seed: two households ranked, and said so.
			await expect(hl.locator('[data-highlight="rank:business"]')).toContainText(
				'Of the two households priced in full this week'
			);
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - window.innerWidth
			);
			expect(overflow).toBeLessThanOrEqual(0);

			await page.goto('/cost/ross');
			await expect(page.locator('[data-incomplete]')).toHaveText('incomplete');
			await expect(page.locator('[data-highlights]')).toHaveCount(0);
		});

		test('the card: one highlight, on desktop and the phone, none when incomplete', async ({
			page
		}) => {
			const c = await card(page, phone);
			await c.locator('[data-town="larkspur"]').click();
			const one = c.locator('[data-card-highlight]');
			await expect(one).toBeVisible();
			await expect(one).toContainText('tinned-fish shop');
			await expect(one.locator('[data-modelled]')).toHaveText('modelled');
			await c.locator('[data-town="ross"]').click();
			await expect(c.locator('[data-card-highlight]')).toHaveCount(0);
		});

		test('stale reads stale, and an incomplete budget hides its break-even', async ({ page }) => {
			await page.goto('/cost/mill-valley');
			const garbage = page.locator('details[data-line="millvalley.util.garbage"]');
			await expect(garbage).toHaveAttribute('data-availability', 'stale');
			await expect(garbage.locator('summary')).toContainText('stale');
			await garbage.locator('summary').click();
			await expect(garbage.locator('[data-input="cart"]')).toContainText('stale: past 2026-06-30');
			// No run succeeded in the seed: the whole budget says it may be out of date.
			await expect(page.locator('[data-stale-budget]')).toBeVisible();

			await page.goto('/cost/ross');
			await expect(page.locator('[data-fiction]')).toHaveText(FICTION);
			await expect(page.locator('[data-incomplete]')).toHaveText('incomplete');
			await expect(page.locator('[data-break-even]')).toHaveCount(0);
			await expect(page.locator('main')).toContainText(
				'No break-even while these can’t be read: Groceries (USDA Liberal plan)'
			);
			await expect(page.locator('details[data-line="ross.food.groceries"]')).toHaveAttribute(
				'data-availability',
				'unavailable'
			);
		});
	});
}

test('a town with no household is a 404', async ({ page }) => {
	expect((await page.goto('/cost/tiburon'))?.status()).toBe(404);
});

/**
 * Every row and the footer whole inside the hero; a highlight either whole beside them or wrapped
 * out of the box entirely, never cut.
 */
async function expectNothingClipped(page: Page, hero: Locator) {
	await page.evaluate(() => document.fonts.ready);
	const g = await hero.evaluate((el) => {
		const box = el.getBoundingClientRect();
		const rect = (s: string) =>
			[...el.querySelectorAll(s)].map((x) => {
				const r = x.getBoundingClientRect();
				return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
			});
		return {
			box: { top: box.top, bottom: box.bottom, right: box.right },
			rows: rect('[data-tv-receipt], [data-tv-total]'),
			foot: rect('[data-tv-footer]')[0],
			highlights: rect('[data-highlight]'),
			well: rect('[data-tv-highlights]')[0] ?? null
		};
	});
	for (const r of g.rows) expect(r.bottom).toBeLessThanOrEqual(g.foot.top);
	expect(g.foot.bottom).toBeLessThanOrEqual(g.box.bottom);
	const shown = g.highlights.filter((r) => g.well && r.left < g.well.right);
	for (const r of shown) {
		expect(r.bottom).toBeLessThanOrEqual(g.well!.bottom);
		expect(r.bottom).toBeLessThanOrEqual(g.foot.top);
	}
	return shown.length;
}

test.describe('the TV', () => {
	test.use({ viewport: { width: 1920, height: 1080 } });
	test.setTimeout(60_000);

	// Oct 22, 23 and 24 (Pacific) are Larkspur's, Mill Valley's and Ross's days in the rotation.
	for (const [town, day, note] of [
		['larkspur', '2026-10-22', null],
		['mill-valley', '2026-10-23', null],
		['ross', '2026-10-24', 'Bought 1998, paid off.']
	] as const) {
		test(`${town} at 1920×1080: nothing clips, the footer shows`, async ({ page }) => {
			await page.route(/\/api\/data\/(?!lifestyle)/, (r) =>
				r.fulfill({ status: 503, body: 'stubbed' })
			);
			await page.clock.install({ time: new Date(`${day}T19:00:00.000Z`) });
			await page.goto('/tv?probe');
			await expect(page.locator('[data-screen-id]').first()).toBeVisible();
			await page.keyboard.press(' ');
			await page.locator('[data-screen-id="composite"]').click();
			const hero = page.locator('[data-tv-lifestyle]');
			await expect(hero).toBeVisible({ timeout: 20_000 });
			await expect(hero).toHaveAttribute('data-tv-lifestyle', town);
			await expect(hero.locator('[data-tv-footer]')).toBeVisible();
			await expect(hero.locator('[data-section-stack]')).toBeVisible();
			await expect(hero.locator('[data-month-map]')).toHaveCount(0);
			if (note) await expect(hero).toContainText(note);
			const shown = await expectNothingClipped(page, hero);
			console.log(`[tv] ${town}: ${shown} highlights whole`);
		});
	}

	test('a box too short for even one highlight shows none, never a cut one', async ({ page }) => {
		await page.route(/\/api\/data\/(?!lifestyle)/, (r) =>
			r.fulfill({ status: 503, body: 'stubbed' })
		);
		await page.clock.install({ time: new Date('2026-10-22T19:00:00.000Z') });
		await page.goto('/tv?probe');
		await expect(page.locator('[data-screen-id]').first()).toBeVisible();
		await page.keyboard.press(' ');
		await page.locator('[data-screen-id="composite"]').click();
		const hero = page.locator('[data-tv-lifestyle]');
		await expect(hero).toBeVisible({ timeout: 20_000 });
		await page.addStyleTag({
			content: '[data-tv-highlights] { flex: none !important; height: 40px !important; }'
		});
		expect(await expectNothingClipped(page, hero)).toBe(0);
	});

	test('a null price reads “can’t be read”, and nothing clips', async ({ page }) => {
		await page.route(/\/api\/data\/(?!lifestyle)/, (r) =>
			r.fulfill({ status: 503, body: 'stubbed' })
		);
		await page.route('**/api/data/lifestyle', async (r) => {
			const res = await r.fetch();
			const body = await res.json();
			for (const h of body.households) {
				h.receipt[0].monthly = null;
				h.receipt[0].availability = 'unavailable';
			}
			await r.fulfill({ response: res, json: body });
		});
		await page.clock.install({ time: new Date('2026-10-22T19:00:00.000Z') });
		await page.goto('/tv?probe');
		await expect(page.locator('[data-screen-id]').first()).toBeVisible();
		await page.keyboard.press(' ');
		await page.locator('[data-screen-id="composite"]').click();
		const hero = page.locator('[data-tv-lifestyle]');
		await expect(hero).toBeVisible({ timeout: 20_000 });
		await expect(hero.locator('[data-tv-receipt]').first()).toContainText('can’t be read');
		await expectNothingClipped(page, hero);
	});

	test('the Cost hero is the household of the day, fiction-labelled, not the composite', async ({
		page
	}) => {
		await page.route(/\/api\/data\/(?!lifestyle)/, (r) =>
			r.fulfill({ status: 503, body: 'stubbed' })
		);
		const composite = page
			.waitForRequest('**/api/data/composite', { timeout: 5_000 })
			.catch(() => null);
		// Oct 22 (Pacific) is Larkspur's day in the rotation: a complete household, with highlights.
		await page.clock.install({ time: new Date('2026-10-22T19:00:00.000Z') });
		await page.goto('/tv?probe');
		await expect(page.locator('[data-screen-id]').first()).toBeVisible();
		await page.keyboard.press(' ');
		const dot = page.locator('[data-screen-id="composite"]');
		await dot.click();
		await expect(dot).toHaveAttribute('aria-current', 'true');
		const hero = page.locator('[data-tv-lifestyle]');
		await expect(hero).toBeVisible({ timeout: 20_000 });
		await expect(hero.locator('[data-fiction]')).toContainText(FICTION);
		await expect(hero.locator('[data-burn]')).toBeVisible();
		// The seed has no successful run: the TV says its numbers may be out of date.
		await expect(hero.locator('[data-tv-stale]')).toContainText('may be out of date');
		// The receipt fills the right half, the household's whole count under it.
		const rows = hero.locator('[data-tv-receipt]');
		await expect(rows).toHaveCount(6);
		await expect(rows.first()).toContainText('tinned-fish shop');
		await expect(hero.locator('[data-tv-total]')).toContainText('40 lines');
		await expect(hero.locator('[data-burn]')).toHaveText(/\$[\d,]+ a month/);
		const items = hero.locator('[data-tv-highlights] [data-highlight]');
		await expect(hero).toHaveAttribute('data-tv-lifestyle', 'larkspur');
		await expect(items.first()).toBeVisible();
		expect(await items.count()).toBeLessThanOrEqual(4);
		await expect(hero.locator('[data-highlight="moversNotComparable"]')).toHaveCount(0);
		await expect(items.first().locator('[data-modelled]')).toHaveText('modelled');
		await expectNothingClipped(page, hero);
		// The hidden map's attribution stays hidden off the map, even opened wide: MapLibre
		// makes it visible itself once the style's sources load, which would sit on the footer.
		const attrib = page.locator('.maplibregl-ctrl-attrib');
		await expect(attrib).toBeAttached();
		await attrib.evaluate((el) => {
			el.classList.remove('maplibregl-attrib-empty');
			el.classList.add('maplibregl-compact', 'maplibregl-compact-show');
		});
		await expect(attrib).toBeHidden();
		// On a map screen it shows, as the map's credit must.
		await page.locator('[data-screen-id="map-county"]').click();
		await expect(attrib).toBeVisible();
		expect(await composite).toBeNull();
	});
});

test.describe('phone 390×844, Cost populated', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

	test('[every section saved open] the populated Lifestyle card keeps §13.3’s limits (Decision 10)', async ({
		page
	}) => {
		await phoneHeight(page, 'every section saved open', {
			// 6,420 is the measured height with Pathogen Watch and Trail Dirt in Outdoors; owner ruling 2026-12-22
			// (from 5,950, 2026-11-15).
			documentLimit: 6420,
			routes: async (p) => {
				await p.route('**/api/data/lifestyle', (r) => r.continue());
				await p.route('**/api/data/driveway', (r) =>
					r.fulfill({ path: 'tests/e2e/fixtures/driveway.json', contentType: 'application/json' })
				);
			},
			populated: async (p) => {
				await expect(p.locator('#cost [data-cars-line]')).toContainText('9.6% electric');
				const c = p.locator('#cost [data-card="lifestyle"]');
				await expect(c.locator('[data-burn]')).toBeVisible();
				await expect(c.locator('a[data-line]')).toHaveCount(6);
				await expect(c.locator('[data-fiction]')).toBeVisible();
				// Measured with the tallest household, not whichever the day's rotation shows.
				let tallest = { town: '', height: 0 };
				for (const b of await c.locator('[data-town]').all()) {
					await b.click();
					await expect(b).toHaveAttribute('aria-pressed', 'true');
					const height = (await c.boundingBox())!.height;
					if (height > tallest.height)
						tallest = { town: (await b.getAttribute('data-town'))!, height };
				}
				await c.locator(`[data-town="${tallest.town}"]`).click();
				await expect(c).toHaveAttribute('data-household', tallest.town);
				console.log(
					`[lifestyle] tallest household ${tallest.town}: ${Math.round(tallest.height)} px`
				);
			}
		});
	});
});
