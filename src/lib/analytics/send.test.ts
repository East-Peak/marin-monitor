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
		expect(init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit' });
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

	it('still works when storage and crypto throw, and never throws itself', async () => {
		const broken = () => {
			throw new Error('blocked');
		};
		vi.stubGlobal('localStorage', { getItem: broken, setItem: broken, removeItem: broken });
		vi.stubGlobal('crypto', { randomUUID: broken });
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
