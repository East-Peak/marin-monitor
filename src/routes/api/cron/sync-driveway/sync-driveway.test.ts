import { BlobNotFoundError } from '@vercel/blob';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { put, head, computeDriveway } = vi.hoisted(() => ({
	put: vi.fn(),
	head: vi.fn(),
	computeDriveway: vi.fn()
}));
vi.mock('@vercel/blob', async (original) => ({
	...(await original<typeof import('@vercel/blob')>()),
	put,
	head
}));
vi.mock('$env/dynamic/private', () => ({ env: { BLOB_READ_WRITE_TOKEN: 'test-token' } }));
vi.mock('$lib/server/cron-auth', () => ({ verifyCronAuth: () => null }));
vi.mock('$lib/server/scrapers/driveway', () => ({ computeDriveway }));

const { GET } = await import('./+server');
const call = () =>
	GET({ request: new Request('https://marinmonitor.com/api/cron/sync-driveway') } as never);

describe('GET /api/cron/sync-driveway', () => {
	beforeEach(() => {
		put.mockReset();
		head.mockReset().mockRejectedValue(new BlobNotFoundError());
		computeDriveway.mockReset();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	it('keeps the last-good blob untouched and fails loudly when the scrape fails', async () => {
		computeDriveway.mockRejectedValue(new Error('CKAN package_show: HTTP 503'));
		const res = await call();
		expect(res.status).toBe(500);
		expect(put).not.toHaveBeenCalled();
	});

	const year = (dataYear: number, totalVehicles: number) => ({
		timestamp: '2026-12-22T12:00:00.000Z',
		asOf: `${dataYear - 1}-12-31`,
		dataYear,
		totalVehicles,
		topMakes: [{ make: 'Toyota', count: 41_000 }],
		fuelBreakdown: [],
		funStats: { rivian: 581, lucid: 12, porsche: 823, tesla: 8795, hydrogen: 52 }
	});

	/** What the job wrote, given what storage held. */
	async function written(stored: object) {
		head.mockResolvedValue({ downloadUrl: 'https://blob.test/driveway' });
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(JSON.stringify(stored)))
		);
		const res = await call();
		vi.unstubAllGlobals();
		expect(res.status).toBe(200);
		return JSON.parse(put.mock.calls[0][1]) as { history: Array<{ dataYear: number }> };
	}

	it('writes the live snapshot on success', async () => {
		computeDriveway.mockResolvedValue({
			current: year(2026, 214_976),
			history: [year(2026, 214_976)]
		});
		const res = await call();
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ ok: true, dataYear: 2026, totalVehicles: 214_976 });
		expect(put).toHaveBeenCalledTimes(1);
	});

	it('keeps a stored year the state has retired, and replaces one it still publishes', async () => {
		computeDriveway.mockResolvedValue({
			current: year(2026, 214_976),
			history: [year(2026, 214_976)]
		});
		const out = await written({ history: [year(2026, 1), year(2018, 200_000)] });
		expect(out.history).toEqual([year(2026, 214_976), year(2018, 200_000)]);
	});

	it('drops the old placeholder years, which carry no date of their own', async () => {
		computeDriveway.mockResolvedValue({
			current: year(2026, 214_976),
			history: [year(2026, 214_976)]
		});
		const { asOf: _asOf, ...placeholder } = year(2024, 210_586);
		const out = await written({ history: [placeholder] });
		expect(out.history.map((h) => h.dataYear)).toEqual([2026]);
	});
});
