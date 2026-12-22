import { fetchWithTimeout, type OwnerOptions } from './fetch-helpers';

/** CDC's weekly Wastewater Viral Activity Level per plant (public domain, updated Fridays). */
const FEED = 'https://data.cdc.gov/resource/atcp-73re.json';

/** CDC's own site ids for the two Marin plants that still report. */
const PLANTS = { 'ID:121': 'novato', 'ID:118': 'central' } as const;
const VIRUSES = { 'SARS-CoV-2': 'covid', 'Influenza A virus': 'flu-a', RSV: 'rsv' } as const;
export const WASTEWATER_LEVELS = ['Very Low', 'Low', 'Moderate', 'High', 'Very High'] as const;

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
	const response = await fetchWithTimeout(`${FEED}?${params}`, {
		headers: { Accept: 'application/json' },
		signal
	});
	if (!response.ok) throw new Error(`CDC wastewater failed: ${response.status}`);
	const rows: unknown = await response.json();
	if (!Array.isArray(rows)) throw new Error('CDC wastewater is not a list');
	const weeks = rows.flatMap((r) => parseWeek(r as Record<string, unknown>) ?? []);
	if (weeks.length === 0) throw new Error('CDC wastewater has no Marin levels');
	return { weeks, checkedAt: now() };
}
