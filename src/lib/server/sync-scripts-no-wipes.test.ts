/**
 * The Mac and GitHub sync scripts, run whole over an in-memory store (Devin 2026-12-21, finding 1):
 * a dead upstream or an unreadable history exits non-zero, writes nothing and leaves the data as
 * it was. The Vercel jobs' twin is `src/routes/api/cron/no-wipes.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryBlob, READ_FAULTS } from '../../../tests/fixtures/memory-blob';

const store = memoryBlob();
/** What a menu page's text says; null when no page loads. */
let menuText: string | null = null;
const launch = vi.fn();

vi.mock('@vercel/blob', async (original) => ({
	...(await original<typeof import('@vercel/blob')>()),
	head: (key: string) => store.sdk.head(key),
	put: (key: string, body: string) => store.sdk.put(key, body)
}));
vi.mock('@playwright/test', () => ({ chromium: { launch } }));
// Camp prices read the neighboring repo first, when this machine has one.
vi.mock('fs/promises', () => {
	const readFile = () => Promise.reject(new Error('no such file'));
	return { readFile, default: { readFile } };
});

const page = {
	goto: async () => {
		if (menuText === null) throw new Error('net::ERR_CONNECTION_REFUSED');
	},
	waitForFunction: async () => {},
	waitForLoadState: async () => {},
	waitForTimeout: async () => {},
	// The scripts evaluate either the Toast state (none here), menu items or the page's text.
	evaluate: async (read: () => unknown) =>
		String(read).includes('innerText') ? menuText : String(read).includes('menu-item') ? [] : null
};
const browser = {
	newContext: async () => ({ newPage: async () => page, close: async () => {} }),
	close: async () => {}
};

const SCRIPTS = {
	'sync-camp-prices': 'marin-camp-prices.json',
	'sync-cappuccino': 'marin-cappuccino.json',
	'sync-dog-walker': 'marin-dog-walker.json',
	'sync-coffee-index': 'marin-coffee-index.json',
	'sync-wine-index': 'marin-wine-index.json'
} as const;
type Script = keyof typeof SCRIPTS;
const NAMES = Object.keys(SCRIPTS) as Script[];

const GOOD = JSON.stringify({
	current: {
		timestamp: '2026-12-01T00:00:00.000Z',
		lastSuccessfulScrapeAt: '2026-12-01',
		shops: []
	},
	history: [{ timestamp: '2026-12-01T00:00:00.000Z' }]
});

const DOWN = () => new Response('down', { status: 503 });
const HEALTHY = (url: string) =>
	url.includes('plumpjack')
		? new Response(JSON.stringify({ products: [{ id: 1, variants: [{ price: '50.00' }] }] }))
		: new Response('<p>$20 - $40/walk</p><p>$645/week</p>');
let upstream: (url: string) => Response;

/** Runs a script to its end: its exit code, 0 when it wrote. */
async function run(script: Script): Promise<number> {
	let code: number | null = null;
	const exited = new Promise<void>((resolve) => {
		vi.spyOn(process, 'exit').mockImplementation(((status?: number) => {
			code ??= status ?? 0;
			resolve();
		}) as never);
		vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
			if (!String(line).startsWith(`[${script}] OK`)) return;
			code ??= 0;
			resolve();
		});
	});
	vi.resetModules();
	// A computed path: the scripts are plain JavaScript, outside the type check.
	await import(`../../../scripts/${script}.mjs`);
	await exited;
	return code!;
}

beforeEach(() => {
	store.reset();
	menuText = null;
	upstream = DOWN;
	launch.mockReset().mockResolvedValue(browser);
	vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'test-token');
	vi.stubGlobal('fetch', async (input: string | URL) => {
		const url = String(input);
		return store.download(url) ?? upstream(url);
	});
	// The scripts pause between requests; nothing here needs the wait.
	const { setTimeout: realSetTimeout } = globalThis;
	vi.stubGlobal('setTimeout', (fn: () => void, ms = 0) => realSetTimeout(fn, ms > 5000 ? ms : 0));
	for (const level of ['warn', 'error'] as const)
		vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

function healthy() {
	menuText = 'Cappuccino\n$5.00\nLatte\n$5.50';
	upstream = HEALTHY;
}

describe('sync scripts never replace good data after a failed fetch', () => {
	it.each(NAMES)('%s: a dead upstream writes nothing', async (script) => {
		store.files.set(SCRIPTS[script], GOOD);
		expect(await run(script)).toBe(1);
		expect(store.writes).toEqual([]);
		expect(store.files.get(SCRIPTS[script])).toBe(GOOD);
	});

	it.each(NAMES.flatMap((script) => READ_FAULTS.map((fault) => [script, fault] as const)))(
		'%s: history read: %s writes nothing',
		async (script, fault) => {
			healthy();
			store.files.set(SCRIPTS[script], GOOD);
			store.breakReads(SCRIPTS[script], fault);
			expect(await run(script)).toBe(1);
			expect(store.writes).toEqual([]);
			expect(store.files.get(SCRIPTS[script])).toBe(GOOD);
		}
	);

	it.each(NAMES)('%s: a good run keeps the history and adds to it', async (script) => {
		healthy();
		store.files.set(SCRIPTS[script], GOOD);
		expect(await run(script)).toBe(0);
		const { history } = JSON.parse(store.files.get(SCRIPTS[script])!);
		expect(history).toHaveLength(2);
		expect(history[1]).toEqual(JSON.parse(GOOD).history[0]);
	});

	it.each(NAMES)('%s: no stored file starts a new history', async (script) => {
		healthy();
		expect(await run(script)).toBe(0);
		expect(JSON.parse(store.files.get(SCRIPTS[script])!).history).toHaveLength(1);
	});

	it('sync-coffee-index: an unreadable legacy cappuccino file, its first-run fallback, writes nothing', async () => {
		healthy();
		store.files.set('marin-cappuccino.json', GOOD);
		store.breakReads('marin-cappuccino.json', 'download is a 503');
		expect(await run('sync-coffee-index')).toBe(1);
		expect(store.writes).toEqual([]);
	});
});
