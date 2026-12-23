import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { parseBlsSeries } from '../../scripts/shared/bls-series.mjs';
import { groceryInflation } from '../../src/lib/grocery/inflation';
import { stub } from './fixtures/v2-height';

/** Two columns of the row are the grocery chart's, so the layout is measured with it drawn. */
const GROCERY = groceryInflation(
	{
		current: {
			lastSuccessfulScrapeAt: '2026-11-12T15:00:00.000Z',
			url: 'https://data.bls.gov',
			...parseBlsSeries(
				JSON.parse(readFileSync('tests/fixtures/costdata/bls-cuurs49bsaf11.json', 'utf8'))
			)
		}
	},
	new Date('2026-11-13T12:00:00Z')
);

/** /cars, from the DMV count in fixtures/driveway.json. */
test('Cost links to the cars page, and it draws the count', async ({ page }) => {
	await page.goto('/cost');
	await page.locator('[data-cars-link]').click();
	await expect(page).toHaveURL(/\/cars$/);
	await expect(page.locator('h1')).toHaveText('What Marin drives');
	await expect(page.locator('[data-year]')).toHaveCount(8);

	// Growth is drawn as growth: each year's electric part is wider than the one before.
	const widths = await page
		.locator('[data-year] [data-fuel="battery-electric"]')
		.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
	expect(widths).toEqual([...widths].sort((a, b) => a - b));
	expect(widths[0]).toBeGreaterThan(0);

	await page.getByText('Numbers by year').click();
	await expect(page.getByRole('row', { name: /^2024/ })).toContainText('14,088');
});

for (const width of [1440, 2000]) {
	test(`the home page's cars tile finishes the last row of Cost at ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 1000 });
		await stub(page);
		await page.route('**/api/data/driveway', (r) =>
			r.fulfill({ path: 'tests/e2e/fixtures/driveway.json', contentType: 'application/json' })
		);
		await page.route('**/api/data/grocery-inflation', (r) => r.fulfill({ json: GROCERY }));
		await page.goto('/');
		const tile = page.locator('#cost .idx > [data-tile="driveway"]');
		await expect(tile.locator('[data-headline]')).toHaveText('9.6%');
		await expect(tile.locator('[data-year]')).toHaveCount(8);
		await expect(page.locator('#cost [data-inflation-chart]')).toBeVisible();
		const [grid, gas, cars] = await page.evaluate(() =>
			['', ' > [data-tile="gas"]', ' > [data-tile="driveway"]'].map((s) => {
				const r = document.querySelector(`#cost .idx${s}`)!.getBoundingClientRect();
				return { top: r.top, right: r.right };
			})
		);
		expect(Math.abs(cars.top - gas.top)).toBeLessThan(1);
		expect(Math.abs(cars.right - grid.right)).toBeLessThan(1);
		await tile.getByRole('link').click();
		await expect(page).toHaveURL(/\/cars$/);
	});
}
