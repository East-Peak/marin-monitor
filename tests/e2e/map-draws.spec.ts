import { expect, test, type Page } from '@playwright/test';
import { preparePhone } from './fixtures/phone-audit';

/**
 * The maps draw: MapLibre loads, its worker runs and features reach the screen. CI runs this
 * before the long phone specs. On 2026-12-21 a dependency upgrade broke the worker's build and
 * left every map blank, while the type check, the unit tests and the review all passed.
 */
type DrawnMap = { queryRenderedFeatures(): unknown[] };
const drawn = (page: Page) =>
	page.evaluate(() => {
		const w = window as unknown as { __v2ProbeMap?: DrawnMap; __tvProbeMap?: DrawnMap };
		return (w.__v2ProbeMap ?? w.__tvProbeMap)?.queryRenderedFeatures().length ?? 0;
	});

for (const path of ['/', '/map', '/tv']) {
	test(`the map on ${path} draws`, async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await preparePhone(page);
		await page.goto(`${path}?probe`);
		await expect
			.poll(() => drawn(page), {
				timeout: 20_000,
				message: `nothing drawn on the ${path} map`
			})
			.toBeGreaterThan(0)
			.catch((e: Error) => {
				throw new Error(`${e.message}\nPage errors: ${[...new Set(errors)].join('; ') || 'none'}`);
			});
	});
}
