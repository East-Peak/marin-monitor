/**
 * A failed fetch never replaces good data (Devin 2026-12-21, finding 1). Every scheduled job
 * here runs its real handler over an in-memory store: when its upstreams all fail, or its own
 * history cannot be read, it answers 500, writes nothing and leaves the stored data as it was.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryBlob, READ_FAULTS } from '../../../../tests/fixtures/memory-blob';

const store = memoryBlob();
vi.mock('@vercel/blob', async (original) => ({
	...(await original<typeof import('@vercel/blob')>()),
	head: (key: string) => store.sdk.head(key),
	put: (key: string, body: string) => store.sdk.put(key, body)
}));
vi.mock('$env/dynamic/private', () => ({ env: { BLOB_READ_WRITE_TOKEN: 'test-token' } }));
vi.mock('$lib/server/cron-auth', () => ({ verifyCronAuth: () => null }));
vi.mock('$lib/server/api-keys', () => ({
	getGooglePlacesApiKey: () => 'k',
	getNrelApiKey: () => 'k',
	getOpenChargeMapApiKey: () => ''
}));
// The real scrapers, except where a test says what a good scrape returned.
vi.mock('$lib/server/scrapers/ev-charging', async (original) => {
	const real = await original<typeof import('$lib/server/scrapers/ev-charging')>();
	return { ...real, scrapeEvCharging: vi.fn(real.scrapeEvCharging) };
});
vi.mock('$lib/server/scrapers/driveway', async (original) => {
	const real = await original<typeof import('$lib/server/scrapers/driveway')>();
	return { ...real, computeDrivewaySnapshot: vi.fn(real.computeDrivewaySnapshot) };
});

vi.mock('$lib/server/scrapers/wine-index', async (original) => {
	const real = await original<typeof import('$lib/server/scrapers/wine-index')>();
	return { ...real, scrapeWineIndex: vi.fn(real.scrapeWineIndex) };
});

const { scrapeEvCharging } = await import('$lib/server/scrapers/ev-charging');
const { computeDrivewaySnapshot } = await import('$lib/server/scrapers/driveway');

const { scrapeWineIndex } = await import('$lib/server/scrapers/wine-index');

const HANDLERS = {
	'sync-gas-prices': (await import('./sync-gas-prices/+server')).GET,
	'sync-police': (await import('./sync-police/+server')).GET,
	'sync-activity': (await import('./sync-activity/+server')).GET,
	'sync-311': (await import('./sync-311/+server')).GET,
	'sync-ev-charging': (await import('./sync-ev-charging/+server')).GET,
	'sync-driveway': (await import('./sync-driveway/+server')).GET,
	'sync-fitness': (await import('./sync-fitness/+server')).GET,
	'sync-school-tuition': (await import('./sync-school-tuition/+server')).GET,
	'sync-composite': (await import('./sync-composite/+server')).GET,
	'sync-wine-index': (await import('./sync-wine-index/+server')).GET
};
type Job = keyof typeof HANDLERS;

const KEYS: Record<Job, string> = {
	'sync-gas-prices': 'marin-gas-prices.json',
	'sync-police': 'marin-police-logs.json',
	'sync-activity': 'marin-activity.json',
	'sync-311': 'marin-311.json',
	'sync-ev-charging': 'marin-ev-charging.json',
	'sync-driveway': 'marin-driveway.json',
	'sync-fitness': 'marin-fitness.json',
	'sync-school-tuition': 'marin-school-tuition.json',
	'sync-composite': 'marin-composite.json',
	'sync-wine-index': 'marin-wine-index.json'
};
const WITH_HISTORY: Job[] = [
	'sync-gas-prices',
	'sync-ev-charging',
	'sync-driveway',
	'sync-fitness',
	'sync-school-tuition',
	'sync-composite',
	'sync-wine-index'
];

const run = (job: Job) =>
	HANDLERS[job]({ request: new Request(`https://localhost/api/cron/${job}`) } as never);

/** What was stored before the run: one older reading each. */
const GOOD = JSON.stringify({
	current: null,
	history: [{ timestamp: '2026-12-01T00:00:00.000Z', dataYear: 2020 }]
});

type Upstream = (url: string, init?: RequestInit) => Response | Promise<Response>;
let upstream: Upstream;
const DOWN: Upstream = () => new Response('down', { status: 503 });

const station = (id: string, type = 'REGULAR_UNLEADED') => ({
	id,
	location: { latitude: 38, longitude: -122.5 },
	fuelOptions: { fuelPrices: [{ type, price: { units: '5', nanos: 0 } }] }
});
const places = (...stations: unknown[]) => new Response(JSON.stringify({ places: stations }));

beforeEach(() => {
	store.reset();
	upstream = DOWN;
	vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
		const url = input instanceof Request ? input.url : String(input);
		return store.download(url) ?? (await upstream(url, init));
	});
	for (const level of ['log', 'warn', 'error'] as const)
		vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	for (const scrape of [scrapeEvCharging, computeDrivewaySnapshot, scrapeWineIndex])
		vi.mocked(scrape).mockReset();
});

async function expectNothingWritten(job: Job) {
	const response = await run(job);
	expect(response.status).toBe(500);
	expect(store.writes).toEqual([]);
	expect(store.files.get(KEYS[job])).toBe(GOOD);
}

describe('when every upstream fails', () => {
	const FETCHING: Job[] = [
		'sync-gas-prices',
		'sync-police',
		'sync-activity',
		'sync-311',
		'sync-ev-charging',
		'sync-driveway',
		'sync-wine-index'
	];

	it.each(FETCHING)('%s: a 503 from everything writes nothing', async (job) => {
		store.files.set(KEYS[job], GOOD);
		await expectNothingWritten(job);
	});

	it.each(FETCHING)('%s: no network at all writes nothing', async (job) => {
		store.files.set(KEYS[job], GOOD);
		upstream = () => Promise.reject(new Error('ECONNREFUSED'));
		await expectNothingWritten(job);
	});
});

describe('when its own history cannot be read', () => {
	/** Upstreams that answer, so only the history read is at fault. */
	function healthyUpstreams() {
		upstream = () => places(station('a'));
		vi.mocked(scrapeEvCharging).mockResolvedValueOnce({
			timestamp: '2026-12-21T00:00:00.000Z',
			stationCount: 238
		} as never);
		vi.mocked(computeDrivewaySnapshot).mockResolvedValueOnce({
			timestamp: '2026-12-21T00:00:00.000Z',
			dataYear: 2026,
			totalVehicles: 210427,
			topMakes: [],
			fuelBreakdown: []
		} as never);
		vi.mocked(scrapeWineIndex).mockResolvedValueOnce({
			timestamp: '2026-12-21T00:00:00.000Z',
			categories: [],
			staffPicks: [],
			allocatedWines: []
		} as never);
	}

	it.each(WITH_HISTORY.flatMap((job) => READ_FAULTS.map((fault) => [job, fault] as const)))(
		'%s: %s writes nothing',
		async (job, fault) => {
			healthyUpstreams();
			store.files.set(KEYS[job], GOOD);
			store.breakReads(KEYS[job], fault);
			await expectNothingWritten(job);
		}
	);

	it.each(WITH_HISTORY)('%s: JSON without a history list writes nothing', async (job) => {
		healthyUpstreams();
		store.files.set(KEYS[job], '{"current":null}');
		expect((await run(job)).status).toBe(500);
		expect(store.writes).toEqual([]);
	});

	it.each(WITH_HISTORY)('%s: a good read keeps the history and adds to it', async (job) => {
		healthyUpstreams();
		store.files.set(KEYS[job], GOOD);
		expect((await run(job)).status).toBe(200);
		const { history } = JSON.parse(store.files.get(KEYS[job])!);
		expect(history).toHaveLength(2);
		expect(history[1]).toEqual(JSON.parse(GOOD).history[0]);
	});

	it.each(WITH_HISTORY)('%s: no stored file starts a new history', async (job) => {
		healthyUpstreams();
		expect((await run(job)).status).toBe(200);
		expect(JSON.parse(store.files.get(KEYS[job])!).history).toHaveLength(1);
	});
});

describe('sync-gas-prices', () => {
	beforeEach(() => void store.files.set(KEYS['sync-gas-prices'], GOOD));

	it('one failed tile of four is a partial county average: writes nothing', async () => {
		let calls = 0;
		upstream = () => (++calls === 3 ? DOWN('') : places(station(`s${calls}`)));
		await expectNothingWritten('sync-gas-prices');
		expect(calls).toBe(4);
	});

	it('stations without a single regular price write nothing', async () => {
		upstream = () => places(station('a', 'DIESEL'));
		await expectNothingWritten('sync-gas-prices');
	});
});

describe('sync-police', () => {
	beforeEach(() => void store.files.set(KEYS['sync-police'], GOOD));

	it('a quiet week, every source answering with nothing, is real and is written', async () => {
		upstream = (url) =>
			new Response(
				url.includes('townoffairfaxca')
					? '[]'
					: url.includes('cityofmillvalley')
						? '{"Documents":[]}'
						: '<html></html>'
			);
		expect((await run('sync-police')).status).toBe(200);
		expect(store.files.get(KEYS['sync-police'])).toBe('[]');
	});

	it('listings that answer while every article behind them fails are failures, not a quiet week', async () => {
		upstream = (url) => {
			if (/nixle\.com/.test(url))
				return new Response('<li id="pub_1"><a href="https://nixle.us/ABC">x</a></li>');
			if (/newsflash/.test(url))
				return new Response(
					'<a href="/CivicAlerts.aspx?AID=7" class="article-title-link" aria-label="Open Article Police arrest">x</a>'
				);
			return DOWN(url);
		};
		await expectNothingWritten('sync-police');
	});

	it('a Mill Valley answer with no document list is a failure', async () => {
		upstream = (url) =>
			url.includes('cityofmillvalley') ? new Response('{"error":"moved"}') : DOWN(url);
		await expectNothingWritten('sync-police');
	});
});

describe('sync-activity', () => {
	beforeEach(() => void store.files.set(KEYS['sync-activity'], GOOD));

	it('fixed hub links are not a live source: their pages answering changes nothing', async () => {
		// Only HEAD requests (the hub links' dates) and the market pages succeed.
		upstream = (url, init) =>
			init?.method === 'HEAD' || url.includes('agriculturalinstitute')
				? new Response('', { headers: { 'last-modified': new Date().toUTCString() } })
				: DOWN(url);
		await expectNothingWritten('sync-activity');
	});

	const feed = (title: string) =>
		new Response(
			`<rss><channel><item><title>${title}</title><link>https://x.test/${title}</link><pubDate>${new Date().toUTCString()}</pubDate><description>crab market</description></item></channel></rss>`
		);

	// Codex review: a group's first or last source failing must not discard the ones that answered.
	it.each([
		['sweetwatermusichall.org'],
		['ranchonicasio.com'],
		['ptreyeslight.com'],
		['marinij.com'],
		['marinmagazine.com']
	])('one feed answering in a group whose others fail keeps its items (%s)', async (host) => {
		upstream = (url, init) =>
			init?.method !== 'HEAD' && url.includes(host) ? feed('survivor') : DOWN(url);
		expect((await run('sync-activity')).status).toBe(200);
		const titles = JSON.parse(store.files.get(KEYS['sync-activity'])!).map(
			(item: { title: string }) => item.title
		);
		expect(titles).toContain('survivor');
	});

	it.each(['macsat19broadway.com', 'dancepalace.org', 'touristclubsf.org'])(
		'one venue calendar answering in a group whose others fail is enough (%s)',
		async (host) => {
			upstream = (url, init) =>
				init?.method !== 'HEAD' && url.includes(host) ? new Response('<html></html>') : DOWN(url);
			expect((await run('sync-activity')).status).toBe(200);
		}
	);

	it.each([
		['Redwood Bark', 'redwoodbark.org'],
		['an event page', 'miwok100k.com'],
		['the Pacifics schedule', 'pacificsbaseball.com'],
		['Marin Rowing', 'marinrowing.org/calendar?format=json']
	])('one live source answering (%s) is enough to publish', async (_, host) => {
		upstream = (url, init) =>
			init?.method !== 'HEAD' && url.includes(host)
				? new Response(host.includes('json') ? '{"mainContent":"<p>Calendar</p>"}' : '<rss></rss>')
				: DOWN(url);
		expect((await run('sync-activity')).status).toBe(200);
		expect(store.writes).toEqual([KEYS['sync-activity']]);
	});
});

describe('sync-composite', () => {
	const INPUTS = [
		'marin-grocery-basket.json',
		'marin-coffee-index.json',
		'marin-cappuccino.json',
		'marin-wine-index.json',
		'marin-fitness.json',
		'marin-school-tuition.json',
		'marin-housing.json',
		'marin-gas-prices.json',
		'marin-camp-prices.json',
		'marin-ikon-pass.json',
		'marin-dog-walker.json',
		'marin-rivian-lease.json'
	];

	it.each(INPUTS)(
		'a storage error reading %s aborts: no fallback figure is written',
		async (key) => {
			store.files.set(KEYS['sync-composite'], GOOD);
			store.files.set(key, '{}');
			store.breakReads(key, 'download is a 503');
			await expectNothingWritten('sync-composite');
		}
	);
});
