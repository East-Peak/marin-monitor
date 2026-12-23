import { expect, test } from '@playwright/test';
import { auditTap, openPhone, preparePhone } from './fixtures/phone-audit';

const PAGE = '/cars';

test.describe('@phone cars', () => {
	test('fits the screen, table open or closed, and its controls can be tapped', async ({
		page
	}, info) => {
		await preparePhone(page);
		await openPhone(page, PAGE, page.locator('[data-year]'));
		const spill = () =>
			page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
		expect(await spill()).toBeLessThanOrEqual(0);
		const failures = await auditTap(page, info, {
			page: PAGE,
			state: 'default',
			control: 'numbers by year',
			target: page.locator('summary'),
			outcome: async () => expect(page.locator('table')).toBeVisible()
		});
		expect(failures).toEqual([]);
		expect(await spill()).toBeLessThanOrEqual(0);
	});
});
