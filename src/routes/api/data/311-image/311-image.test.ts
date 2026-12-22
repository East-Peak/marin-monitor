import { afterEach, describe, expect, it, vi } from 'vitest';

const { head } = vi.hoisted(() => ({ head: vi.fn() }));
vi.mock('@vercel/blob', () => ({ head }));
vi.mock('$env/dynamic/private', () => ({ env: { BLOB_READ_WRITE_TOKEN: 'test-token' } }));

const { GET } = await import('./+server');
const get = () =>
	GET({ url: new URL('https://marinmonitor.com/api/data/311-image?id=1&size=full') } as never);

afterEach(() => vi.unstubAllGlobals());

describe('GET /api/data/311-image', () => {
	const stored = (contentType: string) => {
		head.mockResolvedValue({ downloadUrl: 'https://blob.test/1', contentType });
		const download = vi.fn(async () => new Response('<script>alert(1)</script>'));
		vi.stubGlobal('fetch', download);
		return download;
	};

	it('serves a stored photo as its own type', async () => {
		stored('image/webp');
		const res = await get();
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('image/webp');
	});

	it.each(['text/html; charset=utf-8', 'image/svg+xml'])(
		'never serves something stored as %s',
		async (type) => {
			const download = stored(type);
			expect((await get()).status).toBe(404);
			expect(download).not.toHaveBeenCalled();
		}
	);
});
