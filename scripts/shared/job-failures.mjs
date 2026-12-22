// @ts-check
/**
 * Which data jobs are failing (EAS-124). A failed run leaves one small file per job in storage
 * and the next good run removes it, so the list is empty when all is well and a broken reader is
 * named the day it breaks, not when its data goes stale. The Vercel jobs report from
 * `src/hooks.server.ts`, the Mac jobs from `scripts/sync-runner.sh`; `/api/health/jobs` reads it.
 */
import { del, list, put } from '@vercel/blob';
import { readStoredFile } from './stored-json.mjs';

const PREFIX = 'job-failures/';
const key = (/** @type {string} */ job) => `${PREFIX}${job}.json`;

/** Jobs that run every few hours or oftener: one miss mends itself, so the third in a row alerts. */
const FREQUENT = new Set(['311', 'activity', 'gas-prices', 'gg-alerts', 'news', 'police']);
const TRIES = 3;
/** Half of what `job-report.ts` allows, so the write still fits. */
const READ_MS = 1500;

/** @typedef {{ failures: number, since: string, last: string }} Record */
/** @typedef {Record & { job: string, alert: boolean }} FailingJob */

/**
 * @param {string} job the sync's name without "sync-"
 * @param {boolean} ok
 * @param {{ token: string, now?: Date }} options
 */
export async function recordJobRun(job, ok, { token, now = new Date() }) {
	if (ok) return del(key(job), { token }); // no file, no error
	const last = now.toISOString();
	// A count that is unreadable or slow must not start over: call it enough to alert.
	const enough = { failures: TRIES - 1, since: last };
	/** @type {Record | null} */
	const before = await Promise.race([
		readStoredFile(key(job), token).catch(() => enough),
		new Promise((resolve) => setTimeout(resolve, READ_MS, enough))
	]);
	const record = { failures: (before?.failures ?? 0) + 1, since: before?.since ?? last, last };
	await put(key(job), JSON.stringify(record), {
		access: 'private',
		contentType: 'application/json',
		addRandomSuffix: false,
		allowOverwrite: true,
		token
	});
}

/** @param {string} token @returns {Promise<FailingJob[]>} by name */
export async function failingJobs(token) {
	const { blobs } = await list({ prefix: PREFIX, token });
	const jobs = await Promise.all(
		blobs.map(async ({ pathname, uploadedAt }) => {
			const job = pathname.slice(PREFIX.length).replace(/\.json$/, '');
			try {
				/** @type {Record | null} */
				const record = await readStoredFile(pathname, token);
				if (!record) return null; // mended between the list and the read
				return { job, ...record, alert: !FREQUENT.has(job) || record.failures >= TRIES };
			} catch {
				const seen = uploadedAt.toISOString();
				return { job, failures: 1, since: seen, last: seen, alert: true };
			}
		})
	);
	return jobs.filter((j) => j !== null).sort((a, b) => a.job.localeCompare(b.job));
}
