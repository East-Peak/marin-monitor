/** /cars: Marin's registered vehicles, from the DMV count the monthly job stores. */
import { readFile } from 'node:fs/promises';
import { env } from '$env/dynamic/private';
import { DRIVEWAY_BLOB_KEY } from '$lib/config/driveway';
import { carsPage, parseDriveway } from '$lib/driveway/view';
import { tryReadBlobText } from '$lib/server/blob-endpoint';
import type { PageServerLoad } from './$types';

/** The stored text. Browser tests can't intercept a server read, so they point at a file. */
async function readStored(): Promise<string | null> {
	if (env.DRIVEWAY_FIXTURE && env.VERCEL_ENV !== 'production')
		return readFile(env.DRIVEWAY_FIXTURE, 'utf8');
	const read = await tryReadBlobText(DRIVEWAY_BLOB_KEY);
	return read.ok ? read.text : null;
}

export const load: PageServerLoad = async ({ setHeaders }) => {
	const text = await readStored();
	const data = text === null ? null : parseDriveway(text);
	const cars = data ? carsPage(data) : null;
	// A failed read is never edge-cached as the page.
	setHeaders({
		'Cache-Control': cars
			? 'public, max-age=0, s-maxage=3600, stale-while-revalidate=7200'
			: 'private, no-store'
	});
	return { cars };
};
