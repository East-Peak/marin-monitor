/**
 * Every Vercel data job reports how it ended (EAS-124), from the one place all of them pass
 * through, so a new job is covered without being told to. Production only: a preview or a local
 * run must not mark the live site's jobs.
 */
import { env } from '$env/dynamic/private';
import { hasValidCronAuth } from '$lib/server/cron-auth';
import { recordJobRun } from '../../../scripts/shared/job-failures.mjs';

const JOB = /^\/api\/cron\/sync-([\w-]+)$/;

export async function reportJobRun(request: Request, status: number): Promise<void> {
	const job = JOB.exec(new URL(request.url).pathname)?.[1];
	const token = env.BLOB_READ_WRITE_TOKEN;
	// 4xx is a refusal (no such job, a stopped one), not a run.
	if (!job || !token || env.VERCEL_ENV !== 'production' || (status >= 400 && status < 500)) return;
	if (!hasValidCronAuth(request)) return;
	try {
		await recordJobRun(job, status < 400, { token });
	} catch (err) {
		console.error(`[${job}] could not record how the job ended:`, err);
	}
}
