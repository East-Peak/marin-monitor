import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchIssuePhoto, isPhotoType } from './issue-photos';

/** What SeeClickFix links to, and where it redirects (looked at 2026-12-21: 202 of 202 photos). */
const PHOTO =
	'https://seeclickfix.com/rails/active_storage/representations/redirect/abc/photo.jpeg';
const STORED = 'https://s3.amazonaws.com/ugc.seeclickfix.com/hz52yfsw?X-Amz-Signature=1';

const jpeg = new Uint8Array(2000).fill(1);
const photo = (type: string | null = 'image/jpeg', body: BodyInit = jpeg) =>
	new Response(body, type ? { headers: { 'content-type': type } } : {});
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

function serve(pages: Record<string, () => Response>) {
	const asked: string[] = [];
	vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
		expect(init?.redirect).toBe('manual');
		asked.push(String(input));
		return pages[String(input)]?.() ?? new Response('missing', { status: 404 });
	});
	return asked;
}

afterEach(() => vi.unstubAllGlobals());

describe('fetchIssuePhoto', () => {
	it('follows SeeClickFix’s redirect to its photo storage', async () => {
		serve({ [PHOTO]: () => redirect(STORED), [STORED]: () => photo('image/png') });
		const { type, bytes } = await fetchIssuePhoto(PHOTO);
		expect(type).toBe('image/png');
		expect(bytes.byteLength).toBe(2000);
	});

	it.each([
		'http://169.254.169.254/latest/meta-data/',
		'http://seeclickfix.com/photo.jpeg',
		'https://seeclickfix.com.example.com/photo.jpeg',
		'https://seeclickfix.com@example.com/photo.jpeg',
		'https://seeclickfix.com:8443/photo.jpeg',
		'https://s3.amazonaws.com/another-bucket/photo.jpeg',
		'https://s3.amazonaws.com/ugc.seeclickfix.com/../another-bucket/photo.jpeg',
		'not a url'
	])('never asks for %s, linked or redirected to', async (url) => {
		const linked = serve({});
		await expect(fetchIssuePhoto(url)).rejects.toThrow();
		expect(linked).toEqual([]);

		const redirected = serve({ [PHOTO]: () => redirect(url) });
		await expect(fetchIssuePhoto(PHOTO)).rejects.toThrow();
		expect(redirected.every((u) => u.startsWith('https://seeclickfix.com/'))).toBe(true);
	});

	it('gives up on a redirect loop', async () => {
		const asked = serve({ [PHOTO]: () => redirect(PHOTO) });
		await expect(fetchIssuePhoto(PHOTO)).rejects.toThrow('redirects');
		expect(asked.length).toBeLessThan(10);
	});

	it.each(['text/html; charset=utf-8', 'image/svg+xml', 'application/octet-stream', null])(
		'refuses content type %s',
		async (type) => {
			serve({ [PHOTO]: () => photo(type) });
			await expect(fetchIssuePhoto(PHOTO)).rejects.toThrow('not a photo');
		}
	);

	it('stops reading past the size cap, whatever length was declared', async () => {
		let sent = 0;
		const endless = () =>
			new ReadableStream<Uint8Array>({
				pull(stream) {
					sent += 1;
					stream.enqueue(new Uint8Array(1024 * 1024));
				}
			});
		serve({ [PHOTO]: () => photo('image/jpeg', endless()) });
		await expect(fetchIssuePhoto(PHOTO)).rejects.toThrow('too large');
		expect(sent).toBeLessThan(20);
	});

	it('refuses a body too small to be a photo, and an error page', async () => {
		serve({ [PHOTO]: () => photo('image/jpeg', new Uint8Array(20)) });
		await expect(fetchIssuePhoto(PHOTO)).rejects.toThrow('too small');
		serve({});
		await expect(fetchIssuePhoto(PHOTO)).rejects.toThrow('404');
	});
});

describe('isPhotoType', () => {
	it('is the four photo types, and nothing a browser would run', () => {
		for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
			expect(isPhotoType(type)).toBe(true);
		for (const type of ['text/html', 'image/svg+xml', '', null, undefined])
			expect(isPhotoType(type)).toBe(false);
	});
});
