/**
 * Pathogen Watch: CDC's weekly level for each virus at each reporting Marin plant.
 * The plants have different baselines, so there is no county number, and CDC's weekly
 * levels jump too much to call a trend: eight weeks are drawn and the reader judges.
 */
import type {
	PlantId,
	RareTest,
	VirusId,
	WastewaterLevel,
	WastewaterWeek
} from '$lib/api/marin/wastewater';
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

const latestDate = (samples: readonly { date: string }[]): string | null =>
	samples.reduce<string | null>((a, s) => (a === null || s.date > a ? s.date : a), null);

const RARE_NAMES: Record<RareTest['id'], string> = {
	measles: 'Measles',
	mpox: 'Mpox',
	h5: 'Bird flu (H5)'
};

export interface RareHit {
	id: RareTest['id'];
	label: string;
	plants: { id: PlantId; text: string }[];
}

/**
 * The viruses CDC only answers yes or no for. A hit has a row until four weeks pass without
 * another; the rest share a quiet line, which names a test only if it has a recent sample.
 */
export function rareResults(
	tests: readonly RareTest[],
	now: number
): { found: RareHit[]; quiet: string[] } {
	const today = utc(pacificDate(now));
	const found: RareHit[] = [];
	const clear = new Map<string, string[]>();
	const unknown: string[] = [];
	for (const { id, samples } of tests) {
		const recent = (samples ?? []).filter((s) => today - utc(s.date) <= LAST_KNOWN_DAYS * DAY_MS);
		const plants = PLANTS.map((plant) => {
			const own = recent.filter((s) => s.plant === plant.id);
			return {
				...plant,
				latest: latestDate(own),
				hit: latestDate(own.filter((s) => s.found))
			};
		});
		const hits = plants.flatMap((p) =>
			p.hit
				? [
						{
							id: p.id,
							text: `${p.name}, ${weekName(p.hit)}${p.latest! > p.hit ? ', not since' : ''}`
						}
					]
				: []
		);
		const name = id === 'h5' ? 'bird flu (H5)' : id;
		const sampled = plants.flatMap((p) => (p.latest ? [`${p.name} ${weekName(p.latest)}`] : []));
		if (hits.length) found.push({ id, label: RARE_NAMES[id], plants: hits });
		else if (sampled.length) {
			const dates = sampled.join(', ');
			clear.set(dates, [...(clear.get(dates) ?? []), name]);
		} else unknown.push(name);
	}
	const quiet = [...clear].map(
		([dates, names]) => `Also tested, not found: ${names.join(', ')}. Latest samples: ${dates}.`
	);
	if (unknown.length) quiet.push(`No current result: ${unknown.join(', ')}.`);
	return { found, quiet };
}
