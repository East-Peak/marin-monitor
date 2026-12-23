/** What /cars shows, from the monthly job's stored DMV count. */
import type { DrivewayData, DrivewaySnapshot, DrivewayYear, FuelType } from '$lib/types/driveway';

/** The fuels drawn for each year, in bar order. */
const PLUG_AND_HYBRID = ['battery-electric', 'plug-in-hybrid', 'hybrid'] as const;
type DrawnFuel = (typeof PLUG_AND_HYBRID)[number];

/** Model years are shown in fives. */
const AGE_SPAN = 5;
/** Below this many vehicles (post-office boxes, mostly) a ZIP's share says little. */
const MIN_ZIP_VEHICLES = 1000;
const MAKES_SHOWN = 10;

/** The post office's area, by its towns. */
const ZIP_PLACES: Record<string, string> = {
	'94901': 'San Rafael',
	'94903': 'Terra Linda, Lucas Valley',
	'94904': 'Greenbrae, Kentfield',
	'94920': 'Tiburon, Belvedere',
	'94924': 'Bolinas',
	'94925': 'Corte Madera',
	'94930': 'Fairfax',
	'94939': 'Larkspur',
	'94941': 'Mill Valley',
	'94945': 'Novato, east',
	'94947': 'Novato, west',
	'94949': 'Novato, south',
	'94956': 'Point Reyes Station',
	'94957': 'Ross',
	'94960': 'San Anselmo',
	'94965': 'Sausalito',
	'94973': 'Woodacre'
};

export interface CarsPage {
	asOf: string;
	total: number;
	electric: number;
	electricPct: number;
	/** Oldest first. A part's `width` is its share of the track, on one scale for every year. */
	years: Array<{
		year: number;
		asOf: string;
		total: number;
		electric: number;
		parts: Array<{ key: DrawnFuel; pct: number; width: number }>;
	}>;
	ages: Array<{ label: string; count: number; pct: number; width: number }>;
	zips: Array<{ zip: string; place: string; total: number; pct: number; width: number }>;
	makes: Array<{ make: string; count: number; width: number }>;
	hiddenMakes: number;
}

/** The stored count, or null when it can't be read or predates the ZIP and model-year detail. */
export function parseDriveway(text: string): DrivewayData | null {
	try {
		const data = JSON.parse(text) as DrivewayData | null;
		const current = data?.current;
		const whole =
			!!current?.asOf &&
			[current.zips, current.modelYears, current.topMakes, data?.history].every(
				(list) => Array.isArray(list) && list.length > 0
			);
		return whole ? data : null;
	} catch {
		return null;
	}
}

const fuel = (year: DrivewayYear, type: FuelType) =>
	year.fuelBreakdown.find((f) => f.fuelType === type) ?? { count: 0, pct: 0 };

/** Each row with its bar's width: the largest value fills the track. */
function scaled<T>(rows: T[], value: (row: T) => number): Array<T & { width: number }> {
	const max = Math.max(...rows.map(value), 0);
	return rows.map((row) => ({ ...row, width: max > 0 ? (value(row) / max) * 100 : 0 }));
}

function yearRows(history: DrivewayYear[]): CarsPage['years'] {
	const years = [...history]
		.sort((a, b) => a.dataYear - b.dataYear)
		.map((y) => ({
			year: y.dataYear,
			asOf: y.asOf,
			total: y.totalVehicles,
			electric: fuel(y, 'battery-electric').count,
			parts: PLUG_AND_HYBRID.map((key) => ({ key, pct: fuel(y, key).pct }))
		}));
	const max = Math.max(...years.map((y) => y.parts.reduce((sum, p) => sum + p.pct, 0)));
	return years.map((y) => ({
		...y,
		parts: y.parts.map((p) => ({ ...p, width: max > 0 ? (p.pct / max) * 100 : 0 }))
	}));
}

/** Fives from the newest year down to the oldest the DMV tells apart, then the rest. */
function ageRows({ modelYears, totalVehicles, dataYear }: DrivewaySnapshot): CarsPage['ages'] {
	const known = modelYears.flatMap(({ year, count }) =>
		/^\d{4}$/.test(year) ? [{ year: Number(year), count }] : []
	);
	const newest = Math.max(dataYear, ...known.map((k) => k.year));
	const oldest = Math.min(...known.map((k) => k.year));
	const rows: Array<{ label: string; count: number }> = [];
	for (let to = newest; to >= oldest; to -= AGE_SPAN) {
		const from = Math.max(to - AGE_SPAN + 1, oldest);
		const count = known.reduce((n, k) => (k.year >= from && k.year <= to ? n + k.count : n), 0);
		rows.push({ label: from === to ? `${to}` : `${from}–${to}`, count });
	}
	for (const { year, count } of modelYears) {
		if (year.startsWith('<')) rows.push({ label: `Before ${year.slice(1)}`, count });
		else if (year === 'unknown') rows.push({ label: 'Unknown', count });
	}
	return scaled(rows, (r) => r.count).map((r) => ({ ...r, pct: (r.count / totalVehicles) * 100 }));
}

function zipRows(zips: DrivewaySnapshot['zips']): CarsPage['zips'] {
	const rows = zips
		.filter((z) => z.total >= MIN_ZIP_VEHICLES)
		.map(({ zip, total, electric }) => ({
			zip,
			place: ZIP_PLACES[zip] ?? zip,
			total,
			pct: (electric / total) * 100
		}))
		.sort((a, b) => b.pct - a.pct);
	return scaled(rows, (z) => z.pct);
}

export function carsPage({ current, history }: DrivewayData): CarsPage | null {
	if (!current) return null;
	const electric = fuel(current, 'battery-electric');
	return {
		asOf: current.asOf,
		total: current.totalVehicles,
		electric: electric.count,
		electricPct: electric.pct,
		years: yearRows(history),
		ages: ageRows(current),
		zips: zipRows(current.zips),
		makes: scaled(current.topMakes.slice(0, MAKES_SHOWN), (m) => m.count),
		hiddenMakes: current.hiddenMakes
	};
}
