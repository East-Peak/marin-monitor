import { fetchWithTimeout, type OwnerOptions } from './fetch-helpers';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
/** The hills above Fairfax. One point: the model's rain differs less across Marin than its error. */
const POINT = { lat: 38.005, lon: -122.61 };
const HOUR_MS = 3_600_000;

/** One hour's weather for the dirt, in mm: what fell, and what a reference lawn would lose. */
export interface TrailHour {
	atMs: number;
	rainMm: number;
	et0Mm: number;
}

/** Unbroken hours, about two months back and a week ahead (a model, not a gauge). */
export interface TrailWeather {
	hours: TrailHour[];
	checkedAt: number;
}

const amount = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/**
 * Rain and drying for the trails, or a throw. The dirt remembers, so an hour missing from the
 * past fails the read: it is never taken as dry. One missing from the forecast ends it there.
 */
export async function readTrailWeatherOrThrow({
	signal,
	now = Date.now
}: OwnerOptions & { now?: () => number } = {}): Promise<TrailWeather> {
	const params = new URLSearchParams({
		latitude: String(POINT.lat),
		longitude: String(POINT.lon),
		hourly: 'precipitation,et0_fao_evapotranspiration',
		timeformat: 'unixtime',
		past_days: '61',
		// Counted in UTC days, today's included: always a full week from now.
		forecast_days: '9'
	});
	const response = await fetchWithTimeout(`${FORECAST}?${params}`, {
		headers: { Accept: 'application/json' },
		signal
	});
	if (!response.ok) throw new Error(`Trail weather failed: ${response.status}`);
	const hourly = ((await response.json()) as { hourly?: Record<string, unknown[]> }).hourly;
	const times = hourly?.time;
	if (!Array.isArray(times) || times.length === 0) throw new Error('Trail weather has no hours');
	const checkedAt = now();
	const hours: TrailHour[] = [];
	for (const [i, t] of times.entries()) {
		const rainMm = amount(hourly?.precipitation?.[i]);
		const et0Mm = amount(hourly?.et0_fao_evapotranspiration?.[i]);
		const atMs = Number(t) * 1000;
		const last = hours.at(-1);
		if (rainMm === null || et0Mm === null || (last && atMs !== last.atMs + HOUR_MS)) break;
		hours.push({ atMs, rainMm, et0Mm });
	}
	if (!hours.length || hours[hours.length - 1].atMs < checkedAt)
		throw new Error('Trail weather has a gap before now');
	return { hours, checkedAt };
}
