/**
 * Dates as Marin's pages print them: no zone, often no time, sometimes no year. They are read as
 * Pacific dates, never the server's (production runs on UTC).
 */
import { parsePacificWallTime } from '$lib/dashboard/pacific-time';

export interface PrintedDate {
	/** Null when the page gives none. */
	year: number | null;
	/** 1 to 12. */
	month: number;
	day: number;
}

/** A date with no time of day is held at noon, which is on that date in any US zone. */
const NOON = '12:00';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH =
	'(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';

/** "2027-3-13" */
const ISO = /\b(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/;
/** "06/15/2027" */
const SLASHED = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/;
/** "19 Jun 2026" */
const DAY_FIRST = new RegExp(`\\b(\\d{1,2})\\s+${MONTH}\\s+(\\d{4})\\b`, 'i');
/** "March 14", "Mar 14, 2027", "March 26-29, 2027" (a range's first day) */
const MONTH_FIRST = new RegExp(
	`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:\\s*[-–]\\s*\\d{1,2}(?!\\d))?(?:,?\\s*(\\d{4})\\b)?`,
	'i'
);
const TIME = /\b(\d{1,2}):(\d{2})\s*([ap])\.?m\b/i;

const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** The first date in `text`, or null. */
export function printedDate(text: string): PrintedDate | null {
	let m = ISO.exec(text);
	if (m) return { year: +m[1], month: +m[2], day: +m[3] };
	m = SLASHED.exec(text);
	if (m) return { year: +m[3], month: +m[1], day: +m[2] };
	m = DAY_FIRST.exec(text);
	if (m) return { year: +m[3], month: monthNumber(m[2]), day: +m[1] };
	m = MONTH_FIRST.exec(text);
	return m ? { year: m[3] ? +m[3] : null, month: monthNumber(m[1]), day: +m[2] } : null;
}

const pad = (n: number | string) => String(n).padStart(2, '0');

/** A Pacific calendar day at `time` (HH:MM), or null if there is no such day or time. */
export function pacificAt(year: number, month: number, day: number, time = NOON): Date | null {
	const ms = parsePacificWallTime(`${year}-${pad(month)}-${pad(day)}T${time}`);
	return ms === null ? null : new Date(ms);
}

/** A printed date with its year, at its printed time or noon; null when there is none. */
export function printedInstant(text: string): Date | null {
	const date = printedDate(text);
	if (!date?.year) return null;
	const time = TIME.exec(text);
	const hour = time && (+time[1] % 12) + (time[3].toLowerCase() === 'p' ? 12 : 0);
	return pacificAt(date.year, date.month, date.day, time ? `${pad(hour!)}:${time[2]}` : NOON);
}
