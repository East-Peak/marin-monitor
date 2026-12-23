import { put } from '@vercel/blob';
import { env } from '$env/dynamic/private';
import { computeDriveway } from '$lib/server/scrapers/driveway';
import { verifyCronAuth } from '$lib/server/cron-auth';
import { cronErrorResponse } from '$lib/server/cron-response';
import { readHistory } from '$lib/server/stored-json';
import { DRIVEWAY_BLOB_KEY, MAX_DRIVEWAY_HISTORY } from '$lib/config/driveway';
import type { RequestHandler } from './$types';
import type { DrivewayData, DrivewayYear } from '$lib/types/driveway';

export const config = { maxDuration: 60 };

export const GET: RequestHandler = async ({ request }) => {
	const authError = verifyCronAuth(request);
	if (authError) return authError;

	const start = Date.now();
	try {
		const stored = await readHistory<Partial<DrivewayYear>>(DRIVEWAY_BLOB_KEY);
		const { current: snapshot, history: published } = await computeDriveway();

		// A year the state has retired stays as stored. One without the DMV's own date is a
		// placeholder from before the job read real counts (2026-12-22).
		const years = new Map<number, DrivewayYear>();
		for (const entry of stored) if (entry.asOf) years.set(entry.dataYear!, entry as DrivewayYear);
		for (const entry of published) years.set(entry.dataYear, entry);

		const data: DrivewayData = {
			current: snapshot,
			history: [...years.values()]
				.sort((a, b) => b.dataYear - a.dataYear)
				.slice(0, MAX_DRIVEWAY_HISTORY)
		};

		await put(DRIVEWAY_BLOB_KEY, JSON.stringify(data), {
			access: 'private',
			contentType: 'application/json',
			addRandomSuffix: false,
			allowOverwrite: true,
			token: env.BLOB_READ_WRITE_TOKEN
		});

		const topMake = snapshot.topMakes[0];
		console.log(
			`[sync-driveway] OK: ${snapshot.totalVehicles.toLocaleString()} vehicles (${snapshot.dataYear}), #1 ${topMake?.make} (${topMake?.count.toLocaleString()}) in ${Date.now() - start}ms`
		);

		return new Response(
			JSON.stringify({
				ok: true,
				dataYear: snapshot.dataYear,
				totalVehicles: snapshot.totalVehicles,
				topMakesCount: snapshot.topMakes.length,
				fuelTypesCount: snapshot.fuelBreakdown.length
			}),
			{ headers: { 'Content-Type': 'application/json' } }
		);
	} catch (err) {
		return cronErrorResponse('sync-driveway', err, start);
	}
};
