/**
 * Trail dirt: a drying clock (docs/trail-dirt.md). Rain fills a thin top layer inside the topsoil;
 * what the ground can't hold is mud until it drains; then the top layer dries through hero dirt
 * to firm, and after a long dry spell to dust. An estimate from weather, never a trail report.
 */
import type { TrailHour } from '$lib/api/marin/trail-weather';
import type { ReadoutStop } from './chart-readout';
import { nextDate, PACIFIC, pacificDate, pacificDay } from './pacific-time';

const INCH = 25.4;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

/** Loam: water the top layer gives up freely, and all the topsoil can lose (mm; FAO-56 Table 19). */
const TOP_MM = 9;
const TOPSOIL_MM = 19.2;
/** Bare damp ground dries this much faster than the reference lawn (FAO-56). */
const BARE_SOIL = 1.2;
// The rest are our own judgment, not measurements: docs/trail-dirt.md says why each.
const HERO_MM = 1.9;
const DUST_MM = 3 * TOPSOIL_MM;
const MUD_STARTS_MM = 0.05 * INCH;
const MUD_CAP_MM = 3 * INCH;
const DRY_HOURS_BEFORE_DRAINING = 12;
/** An hour with less than this still lets mud drain. */
const DRAINS_BELOW_MM = 0.01 * INCH;
/** The least the forecast reports: any of it is rain to a rider. */
const RAINING_MM = 0.1;
/** A total this small neither wets a trail nor is worth naming. */
const REAL_RAIN_MM = 0.05 * INCH;

/** Any start gives the same answer after 60 days; well short of that, there is no answer. */
const MIN_HISTORY_MS = 30 * DAY_MS;
const SHOWN_MS = 6 * DAY_MS;

interface Trail {
	/** Hours to drain an inch of standing surplus. */
	drainHours: number;
	/** Its share of open-ground drying. */
	drying: number;
}
const QUICK: Trail = { drainHours: 24, drying: 1 };
const SLOW: Trail = { drainHours: 48, drying: 0.4 };

export type Ground = 'Muddy' | 'Hero' | 'Firm' | 'Dusty';
export interface DirtPoint {
	state: Ground;
	/** For drawing: 2 to 3 muddy, 1 to 2 hero, 0 to 1 firm, 0 dusty. */
	level: number;
}
export interface Verdict {
	state: Ground | 'Raining';
	/** What comes next, in a few words: "until about Monday". */
	note: string;
}
export interface TrailDirt {
	quick: Verdict;
	slow: Verdict;
	rain: string;
	/** Hourly, up to six days either side of now. */
	points: { atMs: number; raining: boolean; quick: DirtPoint; slow: DirtPoint }[];
	nowMs: number;
}

function run(hours: readonly TrailHour[], trail: Trail): DirtPoint[] {
	let top = 0;
	let missing = TOPSOIL_MM;
	let surplus = 0;
	let dryHours = 99;
	let dust = DUST_MM;
	let muddy = false;
	return hours.map(({ rainMm, et0Mm }) => {
		const extra = Math.max(0, rainMm - missing);
		missing = Math.max(0, missing - rainMm);
		top = Math.min(TOP_MM, top + rainMm);
		dust = Math.max(0, dust - (rainMm * DUST_MM) / TOPSOIL_MM);
		surplus = Math.min(MUD_CAP_MM, surplus + extra);
		if (surplus >= MUD_STARTS_MM) muddy = true;
		dryHours = rainMm >= DRAINS_BELOW_MM ? 0 : dryHours + 1;

		const loss = et0Mm * BARE_SOIL * trail.drying;
		if (surplus > 0) {
			if (dryHours >= DRY_HOURS_BEFORE_DRAINING)
				surplus = Math.max(0, surplus - INCH / trail.drainHours);
		} else if (top > 0) {
			const lost = Math.min(loss, top);
			top -= lost;
			missing = Math.min(TOPSOIL_MM, missing + lost);
		} else {
			// Deeper water comes up ever more slowly as the topsoil empties.
			const ease = Math.min(1, (TOPSOIL_MM - missing) / (TOPSOIL_MM - TOP_MM));
			missing = Math.min(TOPSOIL_MM, missing + loss * ease);
			dust = Math.min(DUST_MM, dust + loss);
		}
		if (surplus <= 0) muddy = false;

		if (muddy) return { state: 'Muddy', level: 2 + (surplus / MUD_CAP_MM) ** 0.6 };
		if (top >= HERO_MM) return { state: 'Hero', level: 1 + (top - HERO_MM) / (TOP_MM - HERO_MM) };
		const level = 0.15 * (top / HERO_MM) + 0.85 * (1 - dust / DUST_MM);
		return { state: dust >= DUST_MM && top <= 0 ? 'Dusty' : 'Firm', level };
	});
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: PACIFIC, weekday: 'long' });

function dayName(ms: number, now: number): string {
	const [day, today] = [pacificDate(ms), pacificDate(now)];
	if (day <= today) return 'today';
	if (day === nextDate(today)) return 'tomorrow';
	const name = WEEKDAY.format(ms);
	return name === WEEKDAY.format(now) ? `next ${name}` : name;
}
/** Weekdays are "about"; today and tomorrow say so themselves. */
const about = (day: string) =>
	day === 'today' ? 'later today' : day === 'tomorrow' ? day : `about ${day}`;
/** The last day still good for a ride when a state ends at `ms`: a morning end is the day before. */
const lastDay = (ms: number, now: number) => about(dayName(ms - 12 * HOUR_MS, now));
/** The first day good for a ride when a state starts at `ms`: an evening start is the day after. */
const firstDay = (ms: number, now: number) => about(dayName(ms + 6 * HOUR_MS, now));

function verdict(
	points: readonly DirtPoint[],
	hours: readonly TrailHour[],
	at: number,
	seen: number,
	now: number
): Verdict {
	const next = (from: number, test: (i: number) => boolean): number | null => {
		for (let i = from; i < seen; i++) if (test(i)) return i;
		return null;
	};
	/** A state with no end in sight lasts only as far as the forecast can see. */
	const lastSeen = hours[seen - 1].atMs;
	const unending =
		lastSeen - now >= WEEK_MS ? 'for a week or more' : `at least until ${dayName(lastSeen, now)}`;
	const mudEnds = (from: number) => {
		const end = next(from, (i) => points[i].state !== 'Muddy');
		return end === null ? unending : `until ${firstDay(hours[end].atMs, now)}`;
	};

	if (raining(hours, at)) {
		const stops = next(at + 1, (i) => hours[i].rainMm < RAINING_MM) ?? seen - 1;
		const after = points[stops].state;
		return {
			state: 'Raining',
			note:
				after === 'Muddy'
					? `muddy ${mudEnds(stops)}`
					: after === 'Hero'
						? 'hero once it stops'
						: 'not enough to help yet'
		};
	}

	const { state } = points[at];
	if (state === 'Muddy') return { state, note: mudEnds(at) };
	if (state === 'Hero') {
		const end = next(at, (i) => points[i].state !== 'Hero');
		if (end === null) return { state, note: unending };
		if (points[end].state === 'Muddy') {
			const day = dayName(hours[end].atMs - HOUR_MS, now);
			return { state, note: `until ${day}’s rain` };
		}
		return { state, note: `until ${lastDay(hours[end].atMs, now)}` };
	}
	// Half a dry day of it: passing dampness, or drizzle, is not a hero spell worth planning on.
	const hero = next(at, (i) => i + 12 < points.length && heroFor(points, hours, i, 12));
	if (hero !== null) return { state, note: `hero again ${firstDay(hours[hero].atMs, now)}` };
	return { state, note: state === 'Firm' ? 'hero has faded' : 'until the next good rain' };
}

const heroFor = (
	points: readonly DirtPoint[],
	hours: readonly TrailHour[],
	from: number,
	count: number
) =>
	points.slice(from, from + count).every((p, k) => p.state === 'Hero' && !raining(hours, from + k));

/** Each hour's rain is what fell in the hour before its time, so "now" is the next one. */
const raining = (hours: readonly TrailHour[], at: number) =>
	(hours[at + 1] ?? hours[at]).rainMm >= RAINING_MM;

interface Storm {
	startMs: number;
	endMs: number;
	mm: number;
}
/** Rain with no 24 dry hours inside it, and enough to matter. */
function storms(hours: readonly TrailHour[]): Storm[] {
	const all: Storm[] = [];
	for (const { atMs, rainMm } of hours) {
		if (rainMm < RAINING_MM) continue;
		const last = all.at(-1);
		if (last && atMs - last.endMs <= DAY_MS) {
			last.mm += rainMm;
			last.endMs = atMs;
		} else all.push({ startMs: atMs - HOUR_MS, endMs: atMs, mm: rainMm });
	}
	return all.filter((s) => s.mm >= REAL_RAIN_MM);
}

const inches = (mm: number) => `${(mm / INCH).toFixed(1)} in`;

function rainLine(hours: readonly TrailHour[], at: number, now: number): string {
	const past = hours.slice(0, at + 1);
	const last = storms(past).at(-1);
	if (raining(hours, at)) {
		// Only this storm's rain, by the same day's gap that parts one storm from the next.
		const ours = last && now - last.endMs < DAY_MS;
		return ours ? `Raining, ${inches(last.mm)} so far` : 'Raining';
	}
	const due = storms(hours.slice(at + 1))[0];
	const more =
		due && due.startMs <= now + WEEK_MS ? ` · more due ${dayName(due.startMs, now)}` : '';
	if (!last) {
		const weeks = Math.floor((now - hours[0].atMs) / WEEK_MS);
		return `No real rain in ${weeks} weeks${more.replace('more', 'some')}`;
	}
	const today = pacificDate(now);
	// Stamped at its last hour's end, so midnight's belongs to the day before.
	const fell = last.endMs - 1;
	const day = pacificDate(fell);
	const when =
		day === today
			? 'today'
			: nextDate(day) === today
				? 'yesterday'
				: now - fell < 6 * DAY_MS
					? WEEKDAY.format(fell)
					: pacificDay(fell);
	return `Rain ${when}, ${inches(last.mm)}${more}`;
}

/** The dirt now and for the week either side, or null without the history it depends on. */
export function trailDirt(hours: readonly TrailHour[], now: number): TrailDirt | null {
	const ahead = hours.findIndex((h) => h.atMs > now);
	const at = (ahead < 0 ? hours.length : ahead) - 1;
	if (at < 0 || now - hours[at].atMs >= 2 * HOUR_MS) return null;
	if (now - hours[0].atMs < MIN_HISTORY_MS) return null;
	// Only what starts within a week is reported; the hours past it confirm it.
	const seen = hours.filter((h) => h.atMs < now + WEEK_MS + HOUR_MS).length;
	const quick = run(hours, QUICK);
	const slow = run(hours, SLOW);
	const nowMs = hours[at].atMs;
	return {
		quick: verdict(quick, hours, at, seen, now),
		slow: verdict(slow, hours, at, seen, now),
		rain: rainLine(hours, at, now),
		points: hours.flatMap(({ atMs }, i) =>
			Math.abs(atMs - nowMs) <= SHOWN_MS
				? [{ atMs, raining: raining(hours, i), quick: quick[i], slow: slow[i] }]
				: []
		),
		nowMs
	};
}

const READ_EVERY_HOURS = 3;
const STAMP = new Intl.DateTimeFormat('en-US', {
	timeZone: PACIFIC,
	weekday: 'short',
	hour: 'numeric'
});

/** The chart's readout: both kinds of trail every three hours, with now always among them. */
export function dirtStops({ points, nowMs }: TrailDirt): ReadoutStop[] {
	return points
		.filter((p) => ((p.atMs - nowMs) / HOUR_MS) % READ_EVERY_HOURS === 0)
		.map(({ atMs, raining: wet, quick, slow }) => {
			const when = `${STAMP.format(atMs)}${atMs > nowMs ? ', forecast' : ''}`;
			if (wet)
				return {
					at: atMs,
					y: 1 - quick.level / 3,
					words: { lead: '', figure: 'Raining', tail: when },
					spoken: `Raining, ${when}`
				};
			const same = quick.state === slow.state;
			return {
				at: atMs,
				y: 1 - quick.level / 3,
				words: {
					lead: same ? '' : 'Quick',
					figure: quick.state,
					tail: same ? when : `slow ${slow.state} · ${when}`
				},
				spoken: `Quick to dry ${quick.state}, slow to dry ${slow.state}, ${when}`
			};
		});
}
