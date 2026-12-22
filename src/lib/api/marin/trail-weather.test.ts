import { afterEach, describe, expect, it, vi } from 'vitest';
import { readTrailWeatherOrThrow } from './trail-weather';

const H = 3600;
const NOW = Date.parse('2026-12-22T18:20:00Z');
const start = Math.floor(NOW / 1000 / H) * H - 70 * H;
const body = (over: Record<string, unknown> = {}) => ({
	hourly: {
		time: Array.from({ length: 100 }, (_, i) => start + i * H),
		precipitation: Array.from({ length: 100 }, () => 0.5),
		et0_fao_evapotranspiration: Array.from({ length: 100 }, () => 0.1),
		...over
	}
});
const respond = (json: unknown, status = 200) =>
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(JSON.stringify(json), { status }))
	);
const read = () => readTrailWeatherOrThrow({ now: () => NOW });

afterEach(() => vi.unstubAllGlobals());

describe('readTrailWeatherOrThrow', () => {
	it('asks for 61 days back and 8 ahead, in unix time', async () => {
		respond(body());
		const r = await read();
		const url = new URL(String(vi.mocked(fetch).mock.calls[0][0]));
		expect(Object.fromEntries(url.searchParams)).toMatchObject({
			hourly: 'precipitation,et0_fao_evapotranspiration',
			past_days: '61',
			forecast_days: '8',
			timeformat: 'unixtime'
		});
		expect(r.hours).toHaveLength(100);
		expect(r.hours[0]).toEqual({ atMs: start * 1000, rainMm: 0.5, et0Mm: 0.1 });
		expect(r.checkedAt).toBe(NOW);
	});

	it('a gap before now is a failed read, never a dry hour', async () => {
		const rain: (number | null)[] = Array.from({ length: 100 }, () => 0);
		rain[60] = null;
		respond(body({ precipitation: rain }));
		await expect(read()).rejects.toThrow('gap');
	});

	it('a missing hour is a gap too', async () => {
		const b = body();
		(b.hourly.time as number[]).splice(40, 1);
		respond(b);
		await expect(read()).rejects.toThrow('gap');
	});

	it('a gap in the forecast only shortens it', async () => {
		const rain: (number | null)[] = Array.from({ length: 100 }, () => 0);
		rain[90] = null;
		respond(body({ precipitation: rain }));
		expect((await read()).hours).toHaveLength(90);
	});

	it('hours that never reach now, no hours and an HTTP error all throw', async () => {
		respond(body({ time: Array.from({ length: 100 }, (_, i) => start - 90 * H + i * H) }));
		await expect(read()).rejects.toThrow();
		respond({ hourly: {} });
		await expect(read()).rejects.toThrow();
		respond({}, 500);
		await expect(read()).rejects.toThrow('500');
	});
});
