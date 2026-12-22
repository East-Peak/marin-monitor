import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryBlob } from '../../../tests/fixtures/memory-blob';

const store = memoryBlob();
vi.mock('@vercel/blob', async (original) => ({
	...(await original<typeof import('@vercel/blob')>()),
	head: (key: string) => store.sdk.head(key),
	put: (key: string, body: string) => store.sdk.put(key, body),
	del: (key: string) => store.sdk.del(key),
	list: (options: { prefix: string }) => store.sdk.list(options)
}));

const { failingJobs, recordJobRun } = await import('../../../scripts/shared/job-failures.mjs');

const TOKEN = 'test-token';
const at = (day: number) => new Date(Date.UTC(2027, 0, day, 13, 30));
const fail = (job: string, day: number) => recordJobRun(job, false, { token: TOKEN, now: at(day) });
const pass = (job: string, day: number) => recordJobRun(job, true, { token: TOKEN, now: at(day) });

beforeEach(() => {
	store.reset();
	vi.stubGlobal('fetch', async (url: string) => store.download(url));
});

describe('the failed-job list', () => {
	it('is empty when nothing has failed', async () => {
		await pass('range-rover-lease', 4);
		expect(await failingJobs(TOKEN)).toEqual([]);
		expect(store.writes).toEqual([]);
	});

	it('names a job from its first failure until it next succeeds', async () => {
		await fail('range-rover-lease', 4);
		await fail('range-rover-lease', 11);
		expect(await failingJobs(TOKEN)).toEqual([
			{
				job: 'range-rover-lease',
				failures: 2,
				since: at(4).toISOString(),
				last: at(11).toISOString(),
				alert: true
			}
		]);
		await pass('range-rover-lease', 18);
		expect(await failingJobs(TOKEN)).toEqual([]);
	});

	it('gives a job that runs many times a day three tries before it alerts', async () => {
		const alerts = async () => (await failingJobs(TOKEN)).map((f) => f.alert);
		await fail('gas-prices', 4);
		await fail('gas-prices', 4);
		expect(await alerts()).toEqual([false]);
		await fail('gas-prices', 4);
		expect(await alerts()).toEqual([true]);
	});

	it('does not wait on a slow count: the failure is written inside the job’s time', async () => {
		vi.useFakeTimers();
		vi.spyOn(store.sdk, 'head').mockReturnValueOnce(new Promise<never>(() => {}));
		const done = fail('gas-prices', 4);
		await vi.advanceTimersByTimeAsync(1500);
		vi.useRealTimers();
		await done;
		expect(JSON.parse(store.files.get('job-failures/gas-prices.json')!).failures).toBe(3);
	});

	it('alerts at once when the earlier count cannot be read, rather than starting it over', async () => {
		await fail('gas-prices', 4);
		store.breakReads('job-failures/gas-prices.json', 'download is a 503');
		await fail('gas-prices', 11);
		expect(JSON.parse(store.files.get('job-failures/gas-prices.json')!)).toEqual({
			failures: 3,
			since: at(11).toISOString(),
			last: at(11).toISOString()
		});
	});

	it('lists a job whose record cannot be read, rather than hiding it', async () => {
		await fail('housing', 4);
		store.breakReads('job-failures/housing.json', 'download is a 503');
		expect(await failingJobs(TOKEN)).toMatchObject([{ job: 'housing', alert: true }]);
	});
});
