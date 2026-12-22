// @ts-check
/**
 * What a sync script reads back from storage before it writes. Only "no such file" means there is
 * nothing yet; a timeout, a refused download or unreadable JSON throws, so the script stops before
 * its write and the stored data stays as it was. The routes' twin is
 * `src/lib/server/stored-json.ts`.
 */
import { BlobNotFoundError, head } from '@vercel/blob';

const TIMEOUT_MS = 30_000;

/**
 * @param {string} key
 * @param {string} token
 * @returns {Promise<any>} the stored JSON, or null when there is no such file
 */
export async function readStoredFile(key, token) {
	let downloadUrl;
	try {
		({ downloadUrl } = await head(key, { token }));
	} catch (err) {
		if (err instanceof BlobNotFoundError) return null;
		throw new Error(`${key}: storage lookup failed`, { cause: err });
	}
	const response = await fetch(downloadUrl, {
		headers: { Authorization: `Bearer ${token}` },
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`${key}: storage answered ${response.status}`);
	const stored = await response.json();
	if (stored === null) throw new Error(`${key}: stored JSON is null`);
	return stored;
}

/**
 * @param {string} key
 * @param {string} token
 * @returns {Promise<{ current: any, history: any[] }>} empty only when nothing was ever stored
 */
export async function readStored(key, token) {
	const stored = await readStoredFile(key, token);
	if (stored === null) return { current: null, history: [] };
	if (!Array.isArray(stored?.history)) throw new Error(`${key}: stored JSON has no history list`);
	return { current: stored.current ?? null, history: stored.history };
}
