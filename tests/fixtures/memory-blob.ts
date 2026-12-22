/**
 * An in-memory `@vercel/blob` for the sync jobs' tests: the SDK calls they make, plus the
 * download URL their `fetch` reads. `breakReads` makes the store misbehave the ways it can.
 */
import { BlobNotFoundError } from '@vercel/blob';

const ORIGIN = 'https://blob.test/';

export type ReadFault =
	'head times out' | 'download times out' | 'download is a 503' | 'download is a 404' | 'not JSON';
export const READ_FAULTS: readonly ReadFault[] = [
	'head times out',
	'download times out',
	'download is a 503',
	'download is a 404',
	'not JSON'
];

export function memoryBlob() {
	const files = new Map<string, string>();
	const faults = new Map<string, ReadFault>();
	const writes: string[] = [];

	return {
		files,
		/** Every key written, in order. */
		writes,
		breakReads: (key: string, fault: ReadFault) => void faults.set(key, fault),
		reset() {
			files.clear();
			faults.clear();
			writes.length = 0;
		},
		sdk: {
			BlobNotFoundError,
			async head(key: string) {
				if (faults.get(key) === 'head times out') throw new Error('The operation was aborted');
				if (!files.has(key)) throw new BlobNotFoundError();
				return { downloadUrl: ORIGIN + key, uploadedAt: new Date() };
			},
			async put(key: string, body: string) {
				writes.push(key);
				files.set(key, body);
				return { url: ORIGIN + key };
			},
			async del(key: string) {
				files.delete(key);
			},
			async list({ prefix }: { prefix: string }) {
				const blobs = [...files.keys()]
					.filter((key) => key.startsWith(prefix))
					.map((pathname) => ({ pathname, uploadedAt: new Date() }));
				return { blobs };
			}
		},
		/** The store's answer to a download, or null when the URL is not the store's. */
		download(url: string): Response | null {
			if (!url.startsWith(ORIGIN)) return null;
			const key = url.slice(ORIGIN.length);
			switch (faults.get(key)) {
				case 'download times out':
					throw new Error('The operation was aborted');
				case 'download is a 503':
					return new Response('unavailable', { status: 503 });
				case 'download is a 404':
					return new Response('gone', { status: 404 });
				case 'not JSON':
					return new Response('<html>oops</html>');
				default:
					return new Response(files.get(key));
			}
		}
	};
}
