import { put } from '@vercel/blob';
import { env } from '$env/dynamic/private';
import { verifyCronAuth } from '$lib/server/cron-auth';
import { cronErrorResponse } from '$lib/server/cron-response';
import { readHistory, readStoredJson } from '$lib/server/stored-json';
import {
	buildCompositeSnapshot,
	type CompositeInputs,
	type CampPriceData,
	type IkonPassData,
	type DogWalkerData,
	type RivianLeaseData
} from '$lib/server/scrapers/composite';
import { COMPOSITE_BLOB_KEY, MAX_COMPOSITE_HISTORY } from '$lib/config/composite';
import { CAPPUCCINO_BLOB_KEY, COFFEE_INDEX_BLOB_KEY } from '$lib/config/coffee';
import { WINE_INDEX_BLOB_KEY } from '$lib/config/wine';
import { FITNESS_BLOB_KEY } from '$lib/config/fitness';
import { SCHOOL_TUITION_BLOB_KEY } from '$lib/config/schools';
import type { RequestHandler } from './$types';
import type { CompositeData, CompositeSnapshot } from '$lib/types/composite';
import type { CoffeeData, CoffeeIndexData } from '$lib/types/coffee';
import type { WineIndexData } from '$lib/types/wine';
import type { FitnessData } from '$lib/types/fitness';
import type { SchoolIndexData } from '$lib/types/school';
import type { GasPriceData } from '$lib/types/gas';
import { housingMonths } from '$lib/server/scrapers/housing';
import { frozenBasket } from '$lib/server/grocery-frozen';

export const config = { maxDuration: 60 };

const GROCERY_BLOB_KEY = 'marin-grocery-basket.json';
const GAS_BLOB_KEY = 'marin-gas-prices.json';
const HOUSING_BLOB_KEY = 'marin-housing.json';
const CAMP_PRICES_BLOB_KEY = 'marin-camp-prices.json';
const IKON_PASS_BLOB_KEY = 'marin-ikon-pass.json';
const DOG_WALKER_BLOB_KEY = 'marin-dog-walker.json';
const RIVIAN_LEASE_BLOB_KEY = 'marin-rivian-lease.json';

/** Strip marinNumber.items from a snapshot to keep history entries small */
function toHistoryEntry(snapshot: CompositeSnapshot): CompositeSnapshot {
	return {
		timestamp: snapshot.timestamp,
		tiers: snapshot.tiers,
		compositeScore: snapshot.compositeScore,
		marinNumber: {
			total: snapshot.marinNumber.total,
			items: [], // strip items from history
			annualized: snapshot.marinNumber.annualized
		}
	};
}

export const GET: RequestHandler = async ({ request }) => {
	const authError = verifyCronAuth(request);
	if (authError) return authError;

	const start = Date.now();
	try {
		// Read all index blobs in parallel. A missing one falls back; an unreadable one stops the run.
		const [
			grocery,
			coffee,
			legacyCappuccino,
			wine,
			fitness,
			school,
			housing,
			gas,
			campPrices,
			ikonPass,
			dogWalker,
			rivianLease
		] = await Promise.all([
			readStoredJson<unknown>(GROCERY_BLOB_KEY).then(frozenBasket),
			readStoredJson<CoffeeIndexData>(COFFEE_INDEX_BLOB_KEY),
			readStoredJson<CoffeeData>(CAPPUCCINO_BLOB_KEY),
			readStoredJson<WineIndexData>(WINE_INDEX_BLOB_KEY),
			readStoredJson<FitnessData>(FITNESS_BLOB_KEY),
			readStoredJson<SchoolIndexData>(SCHOOL_TUITION_BLOB_KEY),
			readStoredJson<unknown>(HOUSING_BLOB_KEY).then(housingMonths),
			readStoredJson<GasPriceData>(GAS_BLOB_KEY),
			readStoredJson<CampPriceData>(CAMP_PRICES_BLOB_KEY),
			readStoredJson<IkonPassData>(IKON_PASS_BLOB_KEY),
			readStoredJson<DogWalkerData>(DOG_WALKER_BLOB_KEY),
			readStoredJson<RivianLeaseData>(RIVIAN_LEASE_BLOB_KEY)
		]);

		const inputs: CompositeInputs = {
			grocery,
			cappuccino: coffee ?? legacyCappuccino,
			wine,
			fitness,
			school,
			housing,
			gas,
			campPrices,
			ikonPass,
			dogWalker,
			rivianLease
		};

		const snapshot = buildCompositeSnapshot(inputs);

		const stored = await readHistory<CompositeData['history'][number]>(COMPOSITE_BLOB_KEY);

		// Append to history (capped), stripping items from history entries
		const history = [toHistoryEntry(snapshot), ...stored].slice(0, MAX_COMPOSITE_HISTORY);

		const data: CompositeData = {
			current: snapshot,
			history
		};

		await put(COMPOSITE_BLOB_KEY, JSON.stringify(data), {
			access: 'private',
			contentType: 'application/json',
			addRandomSuffix: false,
			allowOverwrite: true,
			token: env.BLOB_READ_WRITE_TOKEN
		});

		const liveCount = snapshot.marinNumber.items.filter((i) => i.source === 'live').length;
		console.log(
			`[sync-composite] OK: composite=${snapshot.compositeScore}, marinNumber=$${snapshot.marinNumber.total.toLocaleString()}, ${liveCount} live indices, in ${Date.now() - start}ms`
		);

		return new Response(
			JSON.stringify({
				ok: true,
				compositeScore: snapshot.compositeScore,
				marinNumber: snapshot.marinNumber.total,
				liveIndices: liveCount,
				totalIndices: snapshot.marinNumber.items.length
			}),
			{ headers: { 'Content-Type': 'application/json' } }
		);
	} catch (err) {
		return cronErrorResponse('sync-composite', err, start);
	}
};
