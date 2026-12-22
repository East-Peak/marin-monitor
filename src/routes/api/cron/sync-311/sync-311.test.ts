import { beforeEach, describe, expect, it, vi } from 'vitest';

const { put, fetchWithTimeout } = vi.hoisted(() => ({
	put: vi.fn(),
	fetchWithTimeout: vi.fn()
}));
vi.mock('@vercel/blob', () => ({ put }));
vi.mock('$env/dynamic/private', () => ({ env: { BLOB_READ_WRITE_TOKEN: 'test-token' } }));
vi.mock('$lib/server/cron-auth', () => ({ verifyCronAuth: () => null }));
vi.mock('$lib/server/fetch-utils', () => ({ fetchWithTimeout }));

const { GET } = await import('./+server');
const call = () =>
	GET({ request: new Request('https://marinmonitor.com/api/cron/sync-311') } as never);

describe('GET /api/cron/sync-311 never stamps a fresh time on a non-answer (map coverage label)', () => {
	beforeEach(() => {
		put.mockReset();
		fetchWithTimeout.mockReset();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'log').mockImplementation(() => {});
	});

	it.each([[{}], [{ error: 'rate limited' }], [{ issues: null }], [{ issues: 'x' }]])(
		'a 200 body without an issues array (%j) fails loudly and keeps the last-good blob (and its lastUpdated)',
		async (body) => {
			fetchWithTimeout.mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
			const res = await call();
			expect(res.status).toBe(500);
			expect(put).not.toHaveBeenCalled();
		}
	);

	it.each([[[{}]], [['x']], [[null]], [[{ id: '1' }]], [[{ id: 0 }]]])(
		'an issues array with a row that is not an issue (%j) fails loudly and keeps the last-good blob (Codex code review r1 #1)',
		async (issues) => {
			fetchWithTimeout.mockResolvedValue(new Response(JSON.stringify({ issues }), { status: 200 }));
			const res = await call();
			expect(res.status).toBe(500);
			expect(put).not.toHaveBeenCalled();
		}
	);

	it('no issue in the whole county for seven days is a broken answer: it normally holds dozens', async () => {
		fetchWithTimeout.mockResolvedValue(
			new Response(JSON.stringify({ issues: [] }), { status: 200 })
		);
		const res = await call();
		expect(res.status).toBe(500);
		expect(put).not.toHaveBeenCalled();
	});
});

describe('GET /api/cron/sync-311 stores photos, and only photos', () => {
	const link = 'https://seeclickfix.com/photo.jpeg';
	const sync = async (page: Response, image_full = link) => {
		put.mockReset();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const issues = [{ id: 7, media: { image_full, image_square_100x100: null } }];
		const asked = vi.fn(async (_url: string | URL) => page);
		vi.stubGlobal('fetch', asked);
		fetchWithTimeout.mockImplementation(async (url: string) =>
			url.includes('/api/v2/issues') ? new Response(JSON.stringify({ issues })) : asked(url)
		);
		const res = await call();
		vi.unstubAllGlobals();
		expect(res.status).toBe(200);
		return { asked, photos: put.mock.calls.filter(([key]) => key.startsWith('311-images/')) };
	};

	it('stores a photo under its own type', async () => {
		const headers = { 'content-type': 'image/png' };
		const { photos } = await sync(new Response(new Uint8Array(500), { headers }));
		expect(photos).toHaveLength(1);
		expect(photos[0][0]).toBe('311-images/7-full.jpg');
		expect(photos[0][2]).toMatchObject({ contentType: 'image/png' });
	});

	it('stores no web page, and still writes the issues', async () => {
		const headers = { 'content-type': 'text/html' };
		const { photos } = await sync(new Response('<script></script>'.repeat(20), { headers }));
		expect(photos).toEqual([]);
		expect(put).toHaveBeenCalledTimes(1);
	});

	it('never asks an address that is not SeeClickFix’s', async () => {
		const { asked } = await sync(new Response('x'), 'http://169.254.169.254/latest/meta-data/');
		expect(asked).not.toHaveBeenCalled();
	});
});
