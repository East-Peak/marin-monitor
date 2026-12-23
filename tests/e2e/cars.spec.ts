import { expect, test } from '@playwright/test';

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
