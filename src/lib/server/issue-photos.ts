/**
 * Fix It Marin (311) photos, fetched from the links in SeeClickFix's answers. The links are
 * somebody else's data and the photos are served from our own domain, so only a photo from
 * SeeClickFix's own storage gets in.
 */

/** Every photo link starts at the first and redirects to the second (seen 2026-12-21). */
const PHOTO_HOMES = ['https://seeclickfix.com/', 'https://s3.amazonaws.com/ugc.seeclickfix.com/'];
const PHOTO_TYPES: ReadonlySet<unknown> = new Set([
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/gif'
]);
const MAX_REDIRECTS = 3;
/** The largest seen was 0.8 MB. */
const MAX_BYTES = 10 * 1024 * 1024;
const MIN_BYTES = 100;
const TIMEOUT_MS = 10_000;

export const isPhotoType = (type: unknown): type is string => PHOTO_TYPES.has(type);

export interface IssuePhoto {
	type: string;
	bytes: Buffer;
}

/** Follows redirects by hand, so that every address is checked before it is asked. */
async function request(link: string, signal: AbortSignal): Promise<Response> {
	let url = new URL(link);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		if (!PHOTO_HOMES.some((home) => url.href.startsWith(home))) {
			throw new Error(`not SeeClickFix's photo storage: ${url.origin}`);
		}
		const response = await fetch(url, {
			headers: { 'User-Agent': 'MarinMonitor/1.0' },
			redirect: 'manual',
			signal
		});
		const location = response.headers.get('location');
		if (response.status < 300 || response.status > 399 || !location) return response;
		await response.body?.cancel();
		url = new URL(location, url);
	}
	throw new Error('too many redirects');
}

async function readCapped(response: Response): Promise<Buffer> {
	if (!response.body) throw new Error('no body');
	const chunks: Uint8Array[] = [];
	let size = 0;
	// Leaving the loop early cancels the download. (The DOM types leave out Node's iterator.)
	for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
		size += chunk.byteLength;
		if (size > MAX_BYTES) throw new Error(`too large: over ${MAX_BYTES} bytes`);
		chunks.push(chunk);
	}
	if (size < MIN_BYTES) throw new Error(`too small: ${size} bytes`);
	return Buffer.concat(chunks);
}

/** The photo behind an issue's link; throws on anything else. */
export async function fetchIssuePhoto(link: string): Promise<IssuePhoto> {
	const response = await request(link, AbortSignal.timeout(TIMEOUT_MS));
	const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
	if (!response.ok || !isPhotoType(type)) {
		await response.body?.cancel();
		throw new Error(response.ok ? `not a photo: ${type}` : `HTTP ${response.status}`);
	}
	return { type, bytes: await readCapped(response) };
}
