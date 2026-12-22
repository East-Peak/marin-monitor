import type { Page } from '@playwright/test';

const H = 3_600_000;

/** Open-Meteo's rain and drying: 2.4 in three days ago on dry ground, so quick trails are hero
 *  and slow ones still mud. */
export function stubTrailWeather(page: Page, now: number) {
	const hour0 = Math.floor(now / H) * H;
	const hours = Array.from({ length: (61 + 7) * 24 }, (_, i) => i - 61 * 24);
	return page.route(/\/\/api\.open-meteo\.com/, (r) =>
		r.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				hourly: {
					time: hours.map((h) => (hour0 + h * H) / 1000),
					precipitation: hours.map((h) => (h >= -72 && h < -60 ? 5.08 : 0)),
					et0_fao_evapotranspiration: hours.map(() => 0.06)
				}
			})
		})
	);
}
