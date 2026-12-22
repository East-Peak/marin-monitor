import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@vercel/blob', async (importOriginal) => ({
	...(await importOriginal<typeof import('@vercel/blob')>()),
	head: vi.fn(async () => ({ downloadUrl: 'https://blob.test/x' }))
}));

const { readStoredJson } = await import('./stored-json');

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('readStoredJson', () => {
	it('gives up on a download that stalls after its headers', async () => {
		const deadline = new AbortController();
		vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
		vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
			const body = new ReadableStream({
				start(stream) {
					init?.signal?.addEventListener('abort', () => stream.error(new Error('timed out')));
				}
			});
			setTimeout(() => deadline.abort());
			return new Response(body);
		});
		await expect(readStoredJson('x.json')).rejects.toThrow('timed out');
	}, 1000);
});
