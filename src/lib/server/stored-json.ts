/**
 * What a sync job reads back from storage before it writes. Only "no such file" means there is
 * nothing yet; a timeout, a refused download or unreadable JSON throws, so the job stops before
 * its write and the stored data stays as it was. The scripts' twin is
 * `scripts/shared/stored-json.mjs`.
 */
import { BlobNotFoundError, head } from '@vercel/blob';
import { env } from '$env/dynamic/private';
import { fetchWithTimeout } from '$lib/server/fetch-utils';

const TIMEOUT_MS = 8000;

/** The stored JSON, or null when there is no such file. */
export async function readStoredJson<T>(key: string): Promise<T | null> {
	const token = env.BLOB_READ_WRITE_TOKEN;
	let downloadUrl: string;
	try {
		({ downloadUrl } = await head(key, { token }));
	} catch (err) {
		if (err instanceof BlobNotFoundError) return null;
		throw new Error(`${key}: storage lookup failed`, { cause: err });
	}
	const response = await fetchWithTimeout(
		downloadUrl,
		{ headers: { Authorization: `Bearer ${token}` } },
		TIMEOUT_MS
	);
	if (!response.ok) throw new Error(`${key}: storage answered ${response.status}`);
	const stored = (await response.json()) as T | null;
	if (stored === null) throw new Error(`${key}: stored JSON is null`);
	return stored;
}

/** The history a job adds to: empty only when nothing was ever stored. */
export async function readHistory<Entry>(key: string): Promise<Entry[]> {
	const stored = await readStoredJson<{ history?: Entry[] }>(key);
	if (stored === null) return [];
	if (!Array.isArray(stored?.history)) throw new Error(`${key}: stored JSON has no history list`);
	return stored.history;
}
