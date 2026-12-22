import { put } from '@vercel/blob';
import { env } from '$env/dynamic/private';
import { scrapeGasPrices } from '$lib/server/scrapers/gas-prices';
import { verifyCronAuth } from '$lib/server/cron-auth';
import { cronErrorResponse } from '$lib/server/cron-response';
import { readHistory } from '$lib/server/stored-json';
import type { RequestHandler } from './$types';
import type { GasPriceData, GasPriceSnapshot } from '$lib/types/gas';

export const config = { maxDuration: 60 };

const BLOB_KEY = 'marin-gas-prices.json';
const MAX_HISTORY_ENTRIES = 540; // 90 days at 6 polls/day

/** Strip stations[] from a snapshot to keep history entries small */
function toHistoryEntry(
	snapshot: GasPriceSnapshot
): Omit<GasPriceSnapshot, 'stations'> & { stations: [] } {
	return {
		timestamp: snapshot.timestamp,
		stationCount: snapshot.stationCount,
		avgRegular: snapshot.avgRegular,
		avgMidgrade: snapshot.avgMidgrade,
		avgPremium: snapshot.avgPremium,
		avgDiesel: snapshot.avgDiesel,
		minRegular: snapshot.minRegular,
		maxRegular: snapshot.maxRegular,
		stations: []
	};
}

export const GET: RequestHandler = async ({ request }) => {
	const authError = verifyCronAuth(request);
	if (authError) return authError;

	const start = Date.now();
	try {
		const snapshot = await scrapeGasPrices();

		const stored = await readHistory<GasPriceData['history'][number]>(BLOB_KEY);

		// Append to history (capped), omitting stations[] from history entries
		const history = [toHistoryEntry(snapshot), ...stored].slice(0, MAX_HISTORY_ENTRIES);

		const data: GasPriceData = {
			current: snapshot,
			history
		};

		await put(BLOB_KEY, JSON.stringify(data), {
			access: 'private',
			contentType: 'application/json',
			addRandomSuffix: false,
			allowOverwrite: true,
			token: env.BLOB_READ_WRITE_TOKEN
		});

		console.log(
			`[sync-gas-prices] OK: ${snapshot.stationCount} stations in ${Date.now() - start}ms`
		);
		return new Response(
			JSON.stringify({
				ok: true,
				stationCount: snapshot.stationCount,
				avgRegular: snapshot.avgRegular
			}),
			{ headers: { 'Content-Type': 'application/json' } }
		);
	} catch (err) {
		return cronErrorResponse('sync-gas-prices', err, start);
	}
};
