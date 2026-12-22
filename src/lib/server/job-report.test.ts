import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string>);
const recordJobRun = vi.hoisted(() => vi.fn());
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('../../../scripts/shared/job-failures.mjs', () => ({ recordJobRun }));

import { reportJobRun } from './job-report';

const request = (path: string, secret = 's3cret') =>
	new Request(`https://marinmonitor.com${path}`, {
		headers: { authorization: `Bearer ${secret}` }
	});

beforeEach(() => {
	recordJobRun.mockReset();
	Object.assign(env, {
		CRON_SECRET: 's3cret',
		BLOB_READ_WRITE_TOKEN: 't',
		VERCEL_ENV: 'production'
	});
});

describe('reportJobRun', () => {
	it.each([
		[200, true],
		[500, false]
	])('records a %i as ok=%s, under the job’s name', async (status, ok) => {
		await reportJobRun(request('/api/cron/sync-lifestyle'), status);
		expect(recordJobRun).toHaveBeenCalledExactlyOnceWith('lifestyle', ok, { token: 't' });
	});

	it.each([
		['another page', '/api/health', 500],
		['a cron that is not a data job', '/api/cron/check-freshness', 503],
		['a stopped job', '/api/cron/sync-grocery-basket', 410]
	])('ignores %s', async (_what, path, status) => {
		await reportJobRun(request(path), status);
		expect(recordJobRun).not.toHaveBeenCalled();
	});

	it('ignores a caller without the cron secret, so a stranger can neither mark nor clear a job', async () => {
		await reportJobRun(request('/api/cron/sync-housing', 'guess'), 500);
		expect(recordJobRun).not.toHaveBeenCalled();
	});

	it('ignores previews and local runs', async () => {
		env.VERCEL_ENV = 'preview';
		await reportJobRun(request('/api/cron/sync-housing'), 500);
		expect(recordJobRun).not.toHaveBeenCalled();
	});

	it('never turns a finished job into an error', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		recordJobRun.mockRejectedValue(new Error('storage down'));
		await expect(reportJobRun(request('/api/cron/sync-housing'), 200)).resolves.toBeUndefined();
	});
});
