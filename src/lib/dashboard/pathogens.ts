/**
 * Pathogen Watch: CDC's weekly level for each virus at each reporting Marin plant.
 * The plants have different baselines, so there is no county number, and CDC's weekly
 * levels jump too much to call a trend: eight weeks are drawn and the reader judges.
 */
import type { PlantId, VirusId, WastewaterLevel, WastewaterWeek } from '$lib/api/marin/wastewater';
import type { ReadoutStop } from './chart-readout';
import { pacificDate } from './pacific-time';

const VIRUSES: { id: VirusId; label: string }[] = [
	{ id: 'covid', label: 'COVID' },
	{ id: 'flu-a', label: 'Flu A' },
	{ id: 'rsv', label: 'RSV' }
];
const PLANTS: { id: PlantId; name: string }[] = [
	{ id: 'novato', name: 'Novato' },
	{ id: 'central', name: 'Central Marin' }
];

const DAY_MS = 86_400_000;
const WEEKS_SHOWN = 8;
/** CDC posts a week about 6 days after it ends; past two weeks a level is no longer "now". */
const CURRENT_DAYS = 14;
const LAST_KNOWN_DAYS = 28;

export interface PlantLevel {
	id: PlantId;
	name: string;
	level: WastewaterLevel | null;
	/** What the row says, dated whenever the level isn't from the newest week. */
	text: string;
	current: boolean;
	/** The weeks to the newest one; empty once the level is too old to show. */
	strip: { weekEnd: string; level: WastewaterLevel | null }[];
}

export interface PathogenRow {
	id: VirusId;
	label: string;
	plants: PlantLevel[];
}

const utc = (date: string) => Date.parse(`${date}T00:00:00Z`);
const DAY_NAME = new Intl.DateTimeFormat('en-US', {
	timeZone: 'UTC',
	month: 'short',
	day: 'numeric'
});
export const weekName = (weekEnd: string) => DAY_NAME.format(utc(weekEnd));

/** The newest week any plant reported, or null. */
export const newestWeek = (weeks: readonly WastewaterWeek[]): string | null =>
	weeks.reduce<string | null>((a, w) => (a === null || w.weekEnd > a ? w.weekEnd : a), null);

function describe(
	latest: WastewaterWeek | undefined,
	newest: string,
	now: number
): Pick<PlantLevel, 'text' | 'current'> & { drop: boolean } {
	if (!latest) return { text: 'No level reported', current: false, drop: true };
	const age = (utc(pacificDate(now)) - utc(latest.weekEnd)) / DAY_MS;
	const day = weekName(latest.weekEnd);
	if (age > LAST_KNOWN_DAYS)
		return { text: `No current data, last reported ${day}`, current: false, drop: true };
	if (age > CURRENT_DAYS)
		return { text: `Was ${latest.level}, week ending ${day}`, current: false, drop: false };
	const behind = latest.weekEnd < newest ? `, week ending ${day}` : '';
	return { text: `${latest.level}${behind}`, current: true, drop: false };
}

export function pathogenRows(weeks: readonly WastewaterWeek[], now: number): PathogenRow[] {
	const newest = newestWeek(weeks);
	if (newest === null) return [];
	const shown = Array.from({ length: WEEKS_SHOWN }, (_, i) =>
		new Date(utc(newest) - (WEEKS_SHOWN - 1 - i) * 7 * DAY_MS).toISOString().slice(0, 10)
	);
	return VIRUSES.map(({ id, label }) => ({
		id,
		label,
		plants: PLANTS.map((plant) => {
			const own = weeks.filter((w) => w.virus === id && w.plant === plant.id);
			const byWeek = new Map(own.map((w) => [w.weekEnd, w.level]));
			const latest = own.find((w) => w.weekEnd === newestWeek(own));
			const { drop, ...reading } = describe(latest, newest, now);
			return {
				...plant,
				level: latest?.level ?? null,
				...reading,
				strip: drop ? [] : shown.map((weekEnd) => ({ weekEnd, level: byWeek.get(weekEnd) ?? null }))
			};
		})
	}));
}

/** One stop a block, at its middle: its level and the week it covers. */
export const weekStops = (strip: PlantLevel['strip']): ReadoutStop[] =>
	strip.map((w, i) => ({
		at: i + 0.5,
		y: null,
		words: { lead: '', figure: w.level ?? 'No level', tail: `week ending ${weekName(w.weekEnd)}` }
	}));
