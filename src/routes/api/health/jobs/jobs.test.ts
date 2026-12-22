import { beforeEach, describe, expect, it, vi } from 'vitest';

const failingJobs = vi.fn();
vi.mock('../../../../../scripts/shared/job-failures.mjs', () => ({ failingJobs }));
vi.mock('$env/dynamic/private', () => ({ env: { BLOB_READ_WRITE_TOKEN: 'test-token' } }));

const { GET } = await import('./+server');
const get = async () => {
	const response = await GET({} as never);
	return { status: response.status, body: await response.json() };
};
const job = (name: string, alert: boolean) => ({
	job: name,
	failures: 1,
	since: '2027-01-04T13:30:00.000Z',
	last: '2027-01-04T13:30:00.000Z',
	alert
});

beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/health/jobs', () => {
	it('is 200 when nothing is failing', async () => {
		failingJobs.mockResolvedValue([]);
		expect(await get()).toEqual({ status: 200, body: { status: 'ok', jobs: [] } });
	});

	it('is 503 and names the job that failed', async () => {
		failingJobs.mockResolvedValue([job('range-rover-lease', true)]);
		const { status, body } = await get();
		expect(status).toBe(503);
		expect(body).toMatchObject({ status: 'failing', jobs: [{ job: 'range-rover-lease' }] });
	});

	it('shows a frequent job’s first misses without alerting', async () => {
		failingJobs.mockResolvedValue([job('gas-prices', false)]);
		expect(await get()).toMatchObject({ status: 200, body: { jobs: [{ job: 'gas-prices' }] } });
	});

	it('never says ok when the list cannot be read', async () => {
		failingJobs.mockRejectedValue(new Error('storage down'));
		expect(await get()).toEqual({ status: 503, body: { status: 'unknown', jobs: [] } });
	});
});
