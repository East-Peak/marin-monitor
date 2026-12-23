import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Body = {
	event: string;
	distinct_id: string;
	uuid: string;
	properties: Record<string, unknown>;
};

const store = new Map<string, string>();
const storage = {
	getItem: (k: string) => store.get(k) ?? null,
	setItem: (k: string, v: string) => void store.set(k, v),
	removeItem: (k: string) => void store.delete(k)
};
const fetched = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(new Response()));
const bodies = (): Body[] => fetched.mock.calls.map(([, init]) => JSON.parse(String(init.body)));

const nav = (props: Record<string, unknown>) => vi.stubGlobal('navigator', props);
const moment = (href = 'https://marinmonitor.com/', referrer = '') => ({
	href,
	referrer,
	at: Date.UTC(2026, 11, 22)
});

async function load() {
	vi.resetModules();
	return (await import('./send')).send;
}

beforeEach(() => {
	store.clear();
	fetched.mockClear();
	vi.stubGlobal('localStorage', storage);
	vi.stubGlobal('fetch', fetched);
	nav({ webdriver: false });
});
afterEach(() => vi.unstubAllGlobals());

describe('send', () => {
	it('posts one event to the same-origin proxy, without credentials, keeping alive', async () => {
		(await load())('phc_x', '$pageview', {}, moment());
		const [url, init] = fetched.mock.calls[0];
		expect(url).toBe('/ingest/i/v0/e/');
		expect(init).toMatchObject({
			method: 'POST',
			keepalive: true,
			credentials: 'omit',
			// The browser would otherwise add the page's whole address, query and all.
			referrerPolicy: 'no-referrer'
		});
		const [body] = bodies();
		expect(body).toMatchObject({
			api_key: 'phc_x',
			event: '$pageview',
			timestamp: '2026-12-22T00:00:00.000Z'
		});
		expect(body.distinct_id).toMatch(/^[0-9a-f-]{36}$/);
		expect(body.uuid).toMatch(/^[0-9a-f-]{36}$/);
		expect(body.uuid).not.toBe(body.distinct_id);
		expect(body.properties).toMatchObject({
			$process_person_profile: false,
			env: 'local',
			release: expect.any(String),
			display: 'web'
		});
		expect(body.properties).not.toHaveProperty('test');
	});

	it('keeps the visitor id across page loads and gives each event its own uuid', async () => {
		(await load())('phc_x', '$pageview', {}, moment());
		(await load())('phc_x', '$pageview', {}, moment());
		const [a, b] = bodies();
		expect(b.distinct_id).toBe(a.distinct_id);
		expect(b.uuid).not.toBe(a.uuid);
	});

	it('sends origin and path only, and the referring domain only', async () => {
		(await load())(
			'phc_x',
			'$pageview',
			{},
			moment('https://marinmonitor.com/map?sel=311:9&c=1,2#x', 'https://news.example.com/a/b?q=1')
		);
		const [{ properties }] = bodies();
		expect(properties).toMatchObject({
			$current_url: 'https://marinmonitor.com/map',
			$pathname: '/map',
			$host: 'marinmonitor.com',
			$referring_domain: 'news.example.com'
		});
		expect(JSON.stringify(properties)).not.toMatch(/[?#]|sel=|q=1/);
	});

	it.each([
		['an encoded fragment', '/map%2315/37.9735/-122.5311', '37.9735'],
		['an encoded query', '/map%3Fsel=311:9&c=37.9735,-122.5311', '37.9735'],
		['typed text on the 404 page', '/cost/12-oak-st', 'oak']
	])('names only our own pages: %s is /[other]', async (_, path, leak) => {
		(await load())('phc_x', '$pageview', {}, moment(`https://m.com${path}`));
		const [{ properties }] = bodies();
		expect(properties).toMatchObject({
			$pathname: '/[other]',
			$current_url: 'https://m.com/[other]'
		});
		expect(JSON.stringify(properties)).not.toContain(leak);
	});

	it.each([
		'/',
		'/map',
		'/tv',
		'/cars',
		'/cost',
		'/cost/larkspur',
		'/cost/mill-valley',
		'/cost/ross'
	])('names the page %s', async (path) => {
		(await load())('phc_x', '$pageview', {}, moment(`https://m.com${path}`));
		expect(bodies()[0].properties.$pathname).toBe(path);
	});

	it('asks PostHog to derive no location', async () => {
		(await load())('phc_x', '$pageview', {}, moment());
		expect(bodies()[0].properties.$geoip_disable).toBe(true);
	});

	it('says $direct without a referrer', async () => {
		(await load())('phc_x', '$pageview', {}, moment());
		expect(bodies()[0].properties.$referring_domain).toBe('$direct');
	});

	it.each([
		['Do Not Track', { doNotTrack: '1' }],
		['Global Privacy Control', { globalPrivacyControl: true }]
	])('sends nothing and stores no id under %s', async (_, signal) => {
		nav(signal);
		(await load())('phc_x', '$pageview', {}, moment('https://m.com/?analytics_test=1'));
		expect(fetched).not.toHaveBeenCalled();
		expect(store.size).toBe(0);
	});

	it('sends nothing from an automated browser until it is marked, then marks the events', async () => {
		nav({ webdriver: true });
		const send = await load();
		send('phc_x', '$pageview', {}, moment());
		expect(fetched).not.toHaveBeenCalled();
		expect(store.size).toBe(0);
		send('phc_x', '$pageview', {}, moment('https://m.com/?analytics_test=1'));
		send('phc_x', '$pageview', {}, moment());
		expect(bodies().map((b) => b.properties.test)).toEqual([true, true]);
		send('phc_x', '$pageview', {}, moment('https://m.com/?analytics_test=0'));
		expect(fetched).toHaveBeenCalledTimes(2);
	});

	it('marks and clears test mode with storage blocked, for as long as the page lives', async () => {
		const broken = () => {
			throw new Error('blocked');
		};
		vi.stubGlobal('localStorage', { getItem: broken, setItem: broken, removeItem: broken });
		nav({ webdriver: true });
		const send = await load();
		send('phc_x', '$pageview', {}, moment('https://m.com/?analytics_test=1'));
		send('phc_x', '$pageview', {}, moment('https://m.com/map'));
		expect(bodies().map((b) => b.properties.test)).toEqual([true, true]);
		send('phc_x', '$pageview', {}, moment('https://m.com/?analytics_test=0'));
		send('phc_x', '$pageview', {}, moment());
		expect(fetched).toHaveBeenCalledTimes(2);
	});

	it('sends the pageview of /tv marked tv, and no action', async () => {
		const send = await load();
		const tv = moment('https://m.com/tv');
		send('phc_x', 'town_selected', { town: 'ross' }, tv);
		send('phc_x', 'data_error_shown', { panel: 'Map', state: 'stale' }, tv);
		send('phc_x', '$pageview', {}, tv);
		expect(bodies().map((b) => [b.event, b.properties.display])).toEqual([['$pageview', 'tv']]);
	});

	it('sends only listed properties', async () => {
		(await load())('phc_x', 'town_selected', { town: 'ross', typed: 'ro' }, moment());
		expect(bodies()[0].properties).not.toHaveProperty('typed');
		expect(bodies()[0].properties.town).toBe('ross');
	});

	it('reports a failing panel once per page load', async () => {
		const send = await load();
		send('phc_x', 'data_error_shown', { panel: 'Map', state: 'loading' }, moment());
		send('phc_x', 'data_error_shown', { panel: 'Map', state: 'partial' }, moment());
		send('phc_x', 'data_error_shown', { panel: 'Map', state: 'stale' }, moment());
		send('phc_x', 'data_error_shown', { panel: 'News & Civic', state: 'stale' }, moment());
		expect(bodies().map((b) => b.properties.panel)).toEqual(['Map', 'News & Civic']);
	});

	it('sends nothing, and never throws, with no source of random ids', async () => {
		vi.stubGlobal('crypto', {});
		const send = await load();
		expect(() => send('phc_x', '$pageview', {}, moment())).not.toThrow();
		expect(fetched).not.toHaveBeenCalled();
		expect(store.size).toBe(0);
	});

	it('still works when storage and randomUUID throw, and never throws itself', async () => {
		const broken = () => {
			throw new Error('blocked');
		};
		vi.stubGlobal('localStorage', { getItem: broken, setItem: broken, removeItem: broken });
		const real = crypto;
		vi.stubGlobal('crypto', {
			randomUUID: broken,
			getRandomValues: (bytes: Uint8Array) => real.getRandomValues(bytes)
		});
		const send = await load();
		send('phc_x', '$pageview', {}, moment('https://m.com/?analytics_test=1'));
		send('phc_x', '$pageview', {}, moment());
		const [a, b] = bodies();
		expect(a.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(b.distinct_id).toBe(a.distinct_id);
		vi.stubGlobal('fetch', () => {
			throw new Error('no fetch');
		});
		expect(() => send('phc_x', '$pageview', {}, moment())).not.toThrow();
		vi.stubGlobal('fetch', () => Promise.reject(new Error('blocked')));
		expect(() => send('phc_x', '$pageview', {}, moment())).not.toThrow();
	});
});

describe('visits', () => {
	const START = Date.parse('2026-12-22T18:00:00Z');
	const MINUTE = 60_000;

	/** The visit id sent with a page load at each of these minutes. */
	async function visitsAt(minutes: number[], path = '/') {
		for (const minute of minutes)
			(await load())(
				'phc_x',
				'$pageview',
				{},
				{ href: `https://m.com${path}`, referrer: '', at: START + minute * MINUTE }
			);
		return bodies().map((b) => b.properties.$session_id as string);
	}

	it('last until half an hour passes with nothing sent', async () => {
		const [first, second, third, later] = await visitsAt([0, 29, 58, 89]);
		expect([second, third]).toEqual([first, first]);
		expect(later).not.toBe(first);
		expect(new Set(bodies().map((b) => b.distinct_id)).size).toBe(1);
	});

	it('end after a day even in a tab that never rests, as PostHog requires', async () => {
		const visits = await visitsAt(Array.from({ length: 74 }, (_, i) => i * 20));
		expect(new Set(visits.slice(0, 72)).size).toBe(1);
		expect(visits[73]).not.toBe(visits[0]);
	});

	it('carry an id that starts with its own time, as PostHog requires', async () => {
		const [visit] = await visitsAt([0]);
		expect(visit).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(parseInt(visit.replace('-', '').slice(0, 12), 16)).toBe(START);
	});

	it('hold in memory when storage is blocked', async () => {
		const broken = () => {
			throw new Error('blocked');
		};
		vi.stubGlobal('localStorage', { getItem: broken, setItem: broken, removeItem: broken });
		const send = await load();
		send('phc_x', '$pageview', {}, moment());
		send('phc_x', '$pageview', {}, moment());
		const [a, b] = bodies();
		expect(b.properties.$session_id).toBe(a.properties.$session_id);
	});

	it('keep one wallboard visit across its six-hourly reloads, apart from a person’s', async () => {
		const [tv, reload] = await visitsAt([0, 360], '/tv');
		expect(reload).toBe(tv);
		const [, , person] = await visitsAt([361]);
		expect(person).not.toBe(tv);
	});

	const failure = { panel: 'Map', state: 'stale' };
	const later = (minutes: number) => ({
		href: 'https://m.com/',
		referrer: '',
		at: START + minutes * MINUTE
	});

	it('lend a live one to a failing panel, which keeps nothing alive', async () => {
		const send = await load();
		send('phc_x', '$pageview', {}, later(0));
		send('phc_x', 'data_error_shown', failure, later(29));
		send('phc_x', '$pageview', {}, later(31));
		const [first, error, after] = bodies().map((b) => b.properties.$session_id);
		expect(error).toBe(first);
		expect(after).not.toBe(first);
	});

	it('are not started by a failing panel', async () => {
		const send = await load();
		send('phc_x', 'data_error_shown', failure, later(0));
		expect(bodies()[0].properties).not.toHaveProperty('$session_id');
		expect(store.has('mm_analytics_visit')).toBe(false);
		send('phc_x', '$pageview', {}, later(1));
		send('phc_x', 'data_error_shown', { panel: 'Tide', state: 'stale' }, later(45));
		expect(bodies()[2].properties).not.toHaveProperty('$session_id');
	});
});
