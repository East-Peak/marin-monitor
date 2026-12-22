import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchWithTimeout } = vi.hoisted(() => ({ fetchWithTimeout: vi.fn() }));
vi.mock('$lib/server/fetch-utils', () => ({ fetchWithTimeout }));

const { GET } = await import('./+server');

beforeEach(() => {
	fetchWithTimeout.mockReset();
});

describe('GET /api/airport-status', () => {
	it('the response is edge-cached (s-maxage; max-age alone is not honoured by the Vercel edge)', async () => {
		fetchWithTimeout.mockImplementation(async () => new Response('down', { status: 503 }));
		const res = (await GET({} as never)) as Response;
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe(
			'public, max-age=300, s-maxage=300, stale-while-revalidate=300'
		);
	});

	it('a weather report with no time of its own has no observation time, not the time we asked', async () => {
		const report = { icaoId: 'KSFO', temp: 14, dewp: 8, visib: '10+', wdir: 280, wspd: 10 };
		const reportTime = '2026-12-22T01:00:00.000Z';
		fetchWithTimeout.mockImplementation(async (url: string) =>
			url.includes('/metar')
				? Response.json([report, { ...report, icaoId: 'KOAK', reportTime }])
				: new Response('down', { status: 503 })
		);
		const { airports } = await ((await GET({} as never)) as Response).json();
		expect(airports[0].weather.observationTime).toBeNull();
		expect(airports[1].weather.observationTime).toBe(reportTime);
	});
});
