// src/lib/server/scrapers/driveway.ts

import type {
	DrivewayData,
	DrivewaySnapshot,
	DrivewayYear,
	MakeCount,
	FuelBreakdown,
	DrivewayFunStats,
	FuelType,
	VehicleMix
} from '$lib/types/driveway';
import { withSuccessfulScrapeMetadata } from '$lib/server/scrape-metadata';
import {
	CKAN_API_BASE,
	DMV_PACKAGE_ID,
	DMV_REQUIRED_COLUMNS,
	DMV_FUEL_TYPE_MAP,
	MARIN_ZIPS,
	FUEL_TYPE_ORDER,
	MARIN_2024_TOTAL_VEHICLES,
	MARIN_TOTAL_TOLERANCE
} from '$lib/config/driveway';

type FetchLike = (input: string) => Promise<Response>;

interface CkanResource {
	id: string;
	name?: string;
	datastore_active?: boolean;
}

/** Yearly releases are named "1/1/2026 Vehicle Fuel Type Count by Zip Code". */
const RELEASE_NAME = /^1\/1\/(\d{4}) Vehicle Fuel Type Count by Zip Code$/i;

/** How the DMV writes a make it hides for privacy or doesn't know. */
const HIDDEN_MAKE = /^(OTHER\/UNK|OTHER|UNK)$/i;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Release {
	id: string;
	year: number;
}

/**
 * Every yearly release that can be queried, newest first. The newest must be one of them:
 * falling back to last year's would publish old data as a fresh observation.
 */
export function selectReleases(resources: CkanResource[]): Release[] {
	const releases = resources
		.flatMap((r) => {
			const match = RELEASE_NAME.exec(r.name?.trim() ?? '');
			return match ? [{ id: r.id, year: Number(match[1]), active: !!r.datastore_active }] : [];
		})
		.sort((a, b) => b.year - a.year);
	if (!releases.length) throw new Error(`${DMV_PACKAGE_ID}: no datastore resource`);
	if (!releases[0].active) throw new Error(`DMV ${releases[0].year} release is not queryable yet`);
	return releases
		.filter((r) => r.active)
		.map(({ id, year }) => {
			// The id is interpolated into SQL as a table name.
			if (!UUID.test(id)) throw new Error(`DMV ${year}: unexpected resource id`);
			return { id, year };
		});
}

async function ckanResult<T>(fetchImpl: FetchLike, path: string): Promise<T> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 30000);
	try {
		const response = await (fetchImpl as typeof fetch)(`${CKAN_API_BASE}/${path}`, {
			signal: controller.signal
		});
		if (!response.ok) throw new Error(`CKAN ${path.split('?')[0]}: HTTP ${response.status}`);
		const body = (await response.json()) as { success?: boolean; result?: T };
		if (!body.success || !body.result) throw new Error(`CKAN ${path.split('?')[0]}: success=false`);
		return body.result;
	} finally {
		clearTimeout(timeout);
	}
}

/** The release's own spelling of its ZIP column ("Zip Code" until 2021), once its columns check out. */
async function zipColumn(fetchImpl: FetchLike, { id, year }: Release): Promise<string> {
	const { fields } = await ckanResult<{ fields: Array<{ id: string }> }>(
		fetchImpl,
		`datastore_search?resource_id=${id}&limit=0`
	);
	const present = new Set(fields.map((f) => f.id));
	const zip = fields.find((f) => f.id === 'ZIP Code' || f.id === 'Zip Code')?.id;
	const missing: string[] = DMV_REQUIRED_COLUMNS.filter((c) => !present.has(c));
	if (!zip) missing.push('ZIP Code');
	if (!zip || missing.length) throw new Error(`DMV ${year} missing columns: ${missing.join(', ')}`);
	return zip;
}

type SqlRow = Record<string, string | number | null>;

async function query(fetchImpl: FetchLike, sql: string): Promise<SqlRow[]> {
	const { records } = await ckanResult<{ records: SqlRow[] }>(
		fetchImpl,
		`datastore_search_sql?sql=${encodeURIComponent(sql)}`
	);
	return records;
}

const IN_MARIN = `IN (${MARIN_ZIPS.map((z) => `'${z}'`).join(',')})`;

const DUTY: Record<string, VehicleMix['duty']> = { Light: 'light', Heavy: 'heavy' };

/** Marin's vehicles in one release, one row per make, fuel, model year and duty. */
async function readMix(
	fetchImpl: FetchLike,
	{ id }: Release,
	zip: string
): Promise<{ asOf: string; mix: VehicleMix[] }> {
	const rows = await query(
		fetchImpl,
		`SELECT "Make", "Fuel", "Model Year", "Duty", SUM("Vehicles"::int) AS total, MAX("Date")::text AS as_of FROM "${id}" WHERE "${zip}" ${IN_MARIN} GROUP BY "Make", "Fuel", "Model Year", "Duty" ORDER BY total DESC`
	);
	const kinds = new Map<string, VehicleMix>();
	for (const r of rows) {
		const make = String(r['Make'] ?? '').trim();
		const modelYear = String(r['Model Year'] ?? '').trim();
		const kind: VehicleMix = {
			make: !make || HIDDEN_MAKE.test(make) ? null : titleCase(make),
			fuelType: DMV_FUEL_TYPE_MAP[String(r['Fuel'])] ?? 'other',
			modelYear: /^<?\d{4}$/.test(modelYear) ? modelYear : 'unknown',
			duty: DUTY[String(r['Duty'])] ?? 'unknown',
			count: Number(r['total'])
		};
		// Two of the DMV's fuels can be one of ours: a kind still gets one count.
		const key = [kind.make, kind.fuelType, kind.modelYear, kind.duty].join('|');
		const seen = kinds.get(key);
		if (seen) seen.count += kind.count;
		else kinds.set(key, kind);
	}
	const mix = [...kinds.values()].sort((a, b) => b.count - a.count);
	if (mix.some((m) => !Number.isFinite(m.count))) throw new Error('DMV: a count is not a number');
	const asOf = rows.reduce((latest, r) => {
		const day = String(r['as_of'] ?? '').slice(0, 10);
		return day > latest ? day : latest;
	}, '');
	return { asOf, mix };
}

/** Each ZIP's vehicles, and its fully electric ones. */
async function readZips(
	fetchImpl: FetchLike,
	{ id }: Release,
	zip: string
): Promise<DrivewaySnapshot['zips']> {
	const rows = await query(
		fetchImpl,
		`SELECT "${zip}" AS zip, SUM("Vehicles"::int) AS total, SUM(CASE WHEN "Fuel" LIKE 'Battery Electric%' THEN "Vehicles"::int ELSE 0 END) AS electric FROM "${id}" WHERE "${zip}" ${IN_MARIN} GROUP BY "${zip}" ORDER BY total DESC`
	);
	return rows.map((r) => ({
		zip: String(r['zip']),
		total: Number(r['total']),
		electric: Number(r['electric'])
	}));
}

/** Counts added up under one key, most first. */
function sumBy<K>(mix: VehicleMix[], key: (m: VehicleMix) => K): Array<{ key: K; count: number }> {
	const counts = new Map<K, number>();
	for (const m of mix) counts.set(key(m), (counts.get(key(m)) ?? 0) + m.count);
	return [...counts].map(([k, count]) => ({ key: k, count })).sort((a, b) => b.count - a.count);
}

function toFuelBreakdown(mix: VehicleMix[], total: number): FuelBreakdown[] {
	const counts = new Map(sumBy(mix, (m) => m.fuelType).map(({ key, count }) => [key, count]));
	return FUEL_TYPE_ORDER.filter((ft) => counts.has(ft)).map((fuelType) => {
		const count = counts.get(fuelType)!;
		return { fuelType, count, pct: Math.round((count / total) * 10000) / 100 };
	});
}

/**
 * Extract fun stats from make counts and fuel breakdown.
 */
function extractFunStats(makes: MakeCount[], fuel: FuelBreakdown[]): DrivewayFunStats {
	const findMake = (name: string) =>
		makes.find((m) => m.make.toLowerCase() === name.toLowerCase())?.count ?? 0;
	const findFuel = (ft: FuelType) => fuel.find((f) => f.fuelType === ft)?.count ?? 0;

	return {
		rivian: findMake('Rivian'),
		lucid: findMake('Lucid'),
		porsche: findMake('Porsche'),
		tesla: findMake('Tesla'),
		hydrogen: findFuel('hydrogen')
	};
}

/** Convert "TOYOTA" or "toyota" to "Toyota" */
function titleCase(s: string): string {
	// Handle common brand names that shouldn't be naively title-cased
	const brandMap: Record<string, string> = {
		BMW: 'BMW',
		GMC: 'GMC',
		MINI: 'MINI',
		RAM: 'RAM'
	};
	const upper = s.toUpperCase();
	if (brandMap[upper]) return brandMap[upper];
	return s
		.toLowerCase()
		.split(/[\s-]+/)
		.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
		.join(upper.includes('-') ? '-' : ' ');
}

/** Newest first; "<2012" after every year, "unknown" last. */
function toModelYears(mix: VehicleMix[]): DrivewaySnapshot['modelYears'] {
	const rank = (year: string) =>
		year === 'unknown' ? -1 : year.startsWith('<') ? 0 : Number(year);
	return sumBy(mix, (m) => m.modelYear)
		.map(({ key, count }) => ({ year: key, count }))
		.sort((a, b) => rank(b.year) - rank(a.year));
}

/** One release, checked and added up. */
async function readYear(fetchImpl: FetchLike, release: Release, zip: string) {
	const { asOf, mix } = await readMix(fetchImpl, release, zip);
	const { year } = release;
	const totalVehicles = mix.reduce((sum, m) => sum + m.count, 0);
	const drift = Math.abs(totalVehicles - MARIN_2024_TOTAL_VEHICLES) / MARIN_2024_TOTAL_VEHICLES;
	if (drift > MARIN_TOTAL_TOLERANCE) {
		throw new Error(`DMV ${year}: implausible Marin total ${totalVehicles}`);
	}
	const makes = sumBy(mix, (m) => m.make).flatMap(({ key, count }): MakeCount[] =>
		key === null ? [] : [{ make: key, count }]
	);
	if (!makes.length) throw new Error(`DMV ${year}: no makes in the Marin aggregate`);
	const fuelBreakdown = toFuelBreakdown(mix, totalVehicles);
	const entry: DrivewayYear = {
		timestamp: new Date().toISOString(),
		asOf,
		dataYear: year,
		totalVehicles,
		topMakes: makes.slice(0, 20),
		fuelBreakdown,
		funStats: extractFunStats(makes, fuelBreakdown)
	};
	return { entry, mix };
}

/**
 * How long the older years get, counted from the start. The job has 60 s, and the newest year
 * and the write must fit whatever the older ones do.
 */
const OLDER_YEARS_MS = 30_000;

/** An older year only adds to the trend: one that can't be read is left out, not fatal. */
async function readOlderYear(fetchImpl: FetchLike, release: Release): Promise<DrivewayYear | null> {
	try {
		return (await readYear(fetchImpl, release, await zipColumn(fetchImpl, release))).entry;
	} catch (err) {
		console.warn(`[driveway] DMV ${release.year} skipped:`, err);
		return null;
	}
}

/**
 * Marin's registered vehicles from every DMV release still published. Throws when the newest
 * can't be read in full (package, schema, query or an implausible total): the caller keeps
 * the last good blob and its real observation time rather than publishing
 * placeholder data as fresh.
 */
export async function computeDriveway(
	fetchImpl: FetchLike = fetch
): Promise<DrivewayData & { current: DrivewaySnapshot }> {
	const { resources } = await ckanResult<{ resources: CkanResource[] }>(
		fetchImpl,
		`package_show?id=${DMV_PACKAGE_ID}`
	);
	const [newest, ...older] = selectReleases(resources);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), OLDER_YEARS_MS);
	});
	const olderReads = Promise.all(
		older.map((r) => Promise.race([readOlderYear(fetchImpl, r), deadline]))
	);
	const zip = await zipColumn(fetchImpl, newest);
	const [{ entry, mix }, zips] = await Promise.all([
		readYear(fetchImpl, newest, zip),
		readZips(fetchImpl, newest, zip)
	]);
	const zipTotal = zips.reduce((sum, z) => sum + z.total, 0);
	if (zipTotal !== entry.totalVehicles) {
		throw new Error(`DMV ${newest.year}: ZIPs add up to ${zipTotal}, not ${entry.totalVehicles}`);
	}
	const olderYears = await olderReads;
	clearTimeout(timer);

	const { id, year } = newest;
	console.log(`[driveway] DMV ${year} (${id}): ${zipTotal.toLocaleString()} vehicles`);
	return {
		current: withSuccessfulScrapeMetadata({
			...entry,
			hiddenMakes: mix.reduce((sum, m) => sum + (m.make === null ? m.count : 0), 0),
			modelYears: toModelYears(mix),
			zips,
			mix
		}),
		history: [entry, ...olderYears.filter((y) => y !== null)]
	};
}
