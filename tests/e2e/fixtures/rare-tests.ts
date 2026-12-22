import type { Page } from '@playwright/test';

const DAY = 86_400_000;
const FEEDS = { 'akvg-8vrb': 'mev_wt', 'xpxn-rzgz': 'hmpxv clade i', 'mtpu-urpp': 'fluav a h5' };

/** CDC's yes/no tests, both plants sampled last week: nothing found, or bird flu at Novato. */
export async function stubRareTests(page: Page, now: number, { birdFlu = false } = {}) {
	const day = (ago: number) => new Date(now - ago * DAY).toISOString().slice(0, 10);
	for (const [dataset, pcr_target] of Object.entries(FEEDS))
		await page.route(new RegExp(`data\\.cdc\\.gov/resource/${dataset}`), (r) =>
			r.fulfill({
				json: [
					{ site: '121', ago: 8, hit: birdFlu && dataset === 'mtpu-urpp' },
					{ site: '118', ago: 14, hit: false }
				].map(({ site, ago, hit }) => ({
					site,
					pcr_target,
					pcr_target_detect: hit ? 'yes' : 'no',
					sample_collect_date: day(ago)
				}))
			})
		);
}
