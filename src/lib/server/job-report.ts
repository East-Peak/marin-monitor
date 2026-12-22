/**
 * Every Vercel data job reports how it ended (EAS-124), from the one place all of them pass
 * through, so a new job is covered without being told to. Production only: a preview or a local
 * run must not mark the live site's jobs.
 */
import { env } from '$env/dynamic/private';
import { hasValidCronAuth } from '$lib/server/cron-auth';
import { recordJobRun } from '../../../scripts/shared/job-failures.mjs';

const JOB = /^\/api\/cron\/(?:sync|produce)-([\w-]+)$/;
/** The job has done its work: slow storage must not run it past Vercel's time limit. */
const PATIENCE_MS = 3000;

export async function reportJobRun(request: Request, status: number): Promise<void> {
	const job = JOB.exec(new URL(request.url).pathname)?.[1];
	const token = env.BLOB_READ_WRITE_TOKEN;
	// Only 200 is a finished run and only 5xx a failed one: 202 gave way to another, 4xx refused.
	const ok = status === 200;
	if (!job || !token || env.VERCEL_ENV !== 'production' || (!ok && status < 500)) return;
	if (!hasValidCronAuth(request)) return;
	try {
		await Promise.race([
			recordJobRun(job, ok, { token }),
			new Promise((_, reject) =>
				setTimeout(() => reject(new Error(`no answer in ${PATIENCE_MS} ms`)), PATIENCE_MS)
			)
		]);
	} catch (err) {
		console.error(`[${job}] could not record how the job ended:`, err);
	}
}
