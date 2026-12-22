/**
 * Which data jobs are failing, by name (EAS-124).
 * GET /api/health/jobs
 *
 * Public, for an uptime monitor of its own: 503 while any job needs a look, 200 otherwise.
 * /api/health says whether the data is stale; this says a reader broke, usually days sooner.
 */
import { env } from '$env/dynamic/private';
import { failingJobs } from '../../../../../scripts/shared/job-failures.mjs';
import type { RequestHandler } from './$types';

const answer = (status: number, body: object) =>
	new Response(JSON.stringify(body, null, 2), {
		status,
		headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }
	});

export const GET: RequestHandler = async () => {
	try {
		const jobs = await failingJobs(env.BLOB_READ_WRITE_TOKEN ?? '');
		const failing = jobs.some((j) => j.alert);
		return answer(failing ? 503 : 200, { status: failing ? 'failing' : 'ok', jobs });
	} catch (err) {
		console.error('[health/jobs] could not read the list:', err);
		return answer(503, { status: 'unknown', jobs: [] });
	}
};
