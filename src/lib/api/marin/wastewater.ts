import { pacificDate } from '$lib/dashboard/pacific-time';
import { fetchAndRead, type OwnerOptions } from './fetch-helpers';

/** CDC's weekly Wastewater Viral Activity Level per plant (public domain, updated Fridays). */
const FEED = 'https://data.cdc.gov/resource/atcp-73re.json';

/** CDC's own site ids for the two Marin plants that still report. */
const PLANTS = { 'ID:121': 'novato', 'ID:118': 'central' } as const;
const VIRUSES = { 'SARS-CoV-2': 'covid', 'Influenza A virus': 'flu-a', RSV: 'rsv' } as const;
export const WASTEWATER_LEVELS = ['Very Low', 'Low', 'Moderate', 'High', 'Very High'] as const;

/** Rarer viruses: CDC says only whether each sample held one. `sites` differ from the levels' ids. */
const RARE_SITES = { '121': 'novato', '118': 'central' } as const;
const RARE_FEEDS = [
	{ id: 'measles', dataset: 'akvg-8vrb', targets: ['mev_wt'] },
	{ id: 'mpox', dataset: 'xpxn-rzgz', targets: ['hmpxv clade i', 'hmpxv clade ii'] },
	{ id: 'h5', dataset: 'mtpu-urpp', targets: ['fluav a h5'] }
] as const;
const RARE_DAYS = 35;

export const RARE_IDS = RARE_FEEDS.map((f) => f.id);

export type PlantId = (typeof PLANTS)[keyof typeof PLANTS];
export type VirusId = (typeof VIRUSES)[keyof typeof VIRUSES];
export type WastewaterLevel = (typeof WASTEWATER_LEVELS)[number];

export interface WastewaterWeek {
	plant: PlantId;
	virus: VirusId;
	/** The Saturday CDC's week ends on, YYYY-MM-DD. */
	weekEnd: string;
	level: WastewaterLevel;
}

export interface RareSample {
	plant: PlantId;
	/** The day it was collected, YYYY-MM-DD. */
	date: string;
	found: boolean;
}

export interface RareTest {
	id: (typeof RARE_FEEDS)[number]['id'];
	/** The last five weeks' samples; null when the read failed, which is not the same as clear. */
	samples: RareSample[] | null;
}

export interface RareRead {
	tests: RareTest[];
	checkedAt: number;
}

export interface WastewaterRead {
	weeks: WastewaterWeek[];
	checkedAt: number;
}

const own = <T extends object>(map: T, key: unknown): T[keyof T] | null =>
	typeof key === 'string' && Object.hasOwn(map, key) ? map[key as keyof T] : null;

/** A real calendar date (not month 13 or Feb 30), or null. */
function calendarDate(value: unknown): string | null {
	const date = /^\d{4}-\d{2}-\d{2}/.exec(String(value))?.[0];
	const ms = date ? Date.parse(`${date}T00:00:00Z`) : NaN;
	return date && Number.isFinite(ms) && new Date(ms).toISOString().startsWith(date) ? date : null;
}

function parseWeek(row: Record<string, unknown>): WastewaterWeek | null {
	const plant = own(PLANTS, row.site);
	const virus = own(VIRUSES, row.pathogen_target);
	const level = WASTEWATER_LEVELS.find((l) => l === row.site_wval_category);
	const weekEnd = calendarDate(row.week_end);
	return plant && virus && level && weekEnd ? { plant, virus, weekEnd, level } : null;
}

/** The body is read inside the deadline: one that stalls times out too. */
const readRows = (url: string, signal?: AbortSignal): Promise<Record<string, unknown>[]> =>
	fetchAndRead(url, { headers: { Accept: 'application/json' }, signal }, async (response) => {
		if (!response.ok) throw new Error(`CDC wastewater failed: ${response.status}`);
		const rows: unknown = await response.json();
		if (!Array.isArray(rows)) throw new Error('CDC wastewater is not a list');
		return rows;
	});

/**
 * One answer a plant a day. Any target found is a hit; clear needs every target clear, because one
 * mpox clade says nothing about the other.
 */
function samplesOf(
	rows: readonly Record<string, unknown>[],
	targets: readonly string[]
): RareSample[] {
	const days = new Map<
		string,
		{ plant: PlantId; date: string; found: boolean; clear: Set<string> }
	>();
	for (const row of rows) {
		const plant = own(RARE_SITES, row.site);
		const date = calendarDate(row.sample_collect_date);
		const target = targets.find((t) => t === row.pcr_target);
		if (!plant || !date || !target) continue;
		const key = `${plant} ${date}`;
		const day = days.get(key) ?? { plant, date, found: false, clear: new Set() };
		if (row.pcr_target_detect === 'yes') day.found = true;
		else if (row.pcr_target_detect === 'no') day.clear.add(target);
		days.set(key, day);
	}
	return [...days.values()]
		.filter((d) => d.found || d.clear.size === targets.length)
		.map(({ plant, date, found }) => ({ plant, date, found }));
}

/** Each rarer virus on its own: one failed read never hides another's result. */
export async function readRareTestsOrThrow({
	signal,
	now = Date.now
}: OwnerOptions & { now?: () => number } = {}): Promise<RareRead> {
	const since = pacificDate(now() - RARE_DAYS * 86_400_000);
	const params = new URLSearchParams({
		$select: 'site,pcr_target,pcr_target_detect,sample_collect_date',
		$where: `state_territory='ca' AND counties_served='Marin' AND sample_collect_date>='${since}'`,
		$order: 'sample_collect_date DESC',
		$limit: '500'
	});
	const tests = await Promise.all(
		RARE_FEEDS.map(async ({ id, dataset, targets }) => ({
			id,
			samples: await readRows(
				`https://data.cdc.gov/resource/${dataset}.json?${params}`,
				signal
			).then(
				(rows) => samplesOf(rows, targets),
				() => null
			)
		}))
	);
	if (tests.every((t) => t.samples === null)) throw new Error('CDC wastewater tests: no answer');
	return { tests, checkedAt: now() };
}

/** An unread test keeps its last samples, which age out by their own dates. */
export const keepLastSamples = (
	tests: readonly RareTest[],
	last: readonly RareTest[] = []
): RareTest[] => tests.map((t) => (t.samples ? t : (last.find((old) => old.id === t.id) ?? t)));

/** CDC's levels exactly as published, newest first, or a throw: a failed read is never "no virus". */
export async function readWastewaterOrThrow({
	signal,
	now = Date.now
}: OwnerOptions & { now?: () => number } = {}): Promise<WastewaterRead> {
	const params = new URLSearchParams({
		$select: 'site,week_end,pathogen_target,site_wval_category',
		// Exact match: a loose one also returns Marinette, Wisconsin.
		$where: "state_territory='California' AND counties_served='Marin'",
		$order: 'week_end DESC',
		$limit: '200'
	});
	const rows = await readRows(`${FEED}?${params}`, signal);
	const weeks = rows.flatMap((r) => parseWeek(r) ?? []);
	if (weeks.length === 0) throw new Error('CDC wastewater has no Marin levels');
	return { weeks, checkedAt: now() };
}
