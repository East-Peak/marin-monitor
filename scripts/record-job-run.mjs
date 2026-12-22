#!/usr/bin/env node
// @ts-check
/** Usage: record-job-run.mjs <job> <exit status>. sync-runner.sh calls it as every job ends. */
import { recordJobRun } from './shared/job-failures.mjs';

const [job, status] = process.argv.slice(2);
const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!job || !status || !token) {
	console.error('record-job-run: needs a job, its exit status and BLOB_READ_WRITE_TOKEN');
	process.exit(1);
}
await recordJobRun(job, status === '0', { token });
