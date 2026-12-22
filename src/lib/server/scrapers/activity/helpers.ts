/**
 * Pure helper functions shared across activity scraper sub-modules.
 * All functions are pure (no I/O) and independently testable.
 */
import type { NewsItem } from '$lib/types';
import { PACIFIC, pacificDate } from '$lib/dashboard/pacific-time';
import { stripHtml, excerpt, slugify, toIsoDate } from '../shared';
import { pacificAt, printedDate } from '../pacific-dates';
import type { BuildItemParams } from './types';

export const MAX_PAST_DAYS = 300;
export const MAX_FUTURE_DAYS = 400;

/** The Pacific calendar year and month (1 to 12) at `now`. */
function pacificYearMonth(now: number): { year: number; month: number } {
	const [year, month] = pacificDate(now).split('-').map(Number);
	return { year, month };
}

export function getPacificsSeasonYear(now: number): number {
	const { year, month } = pacificYearMonth(now);
	return month >= 10 ? year + 1 : year;
}

export function buildPacificsScheduleUrl(now: number): string {
	return `https://www.pacificsbaseball.com/pacifics.asp?page=11&team=801&year=${getPacificsSeasonYear(now)}`;
}

export function inferSeasonSpanningYear(month: number, now: number): number {
	const { year, month: current } = pacificYearMonth(now);
	if (month >= 8) return current < 7 ? year - 1 : year;
	return current >= 9 ? year + 1 : year;
}

/**
 * The year of a date printed without one: last, this or next year, whichever puts it nearest to
 * `now`. "Dec 28" read on January 2 was last week; an annual race rolls to its next date about
 * half a year after the last.
 */
export function inferLikelyCalendarYear(dateText: string, now: number): number {
	const { year } = pacificYearMonth(now);
	const date = printedDate(dateText);
	if (!date) return year;
	const distance = (y: number) => {
		const at = pacificAt(y, date.month, date.day);
		return at ? Math.abs(at.getTime() - now) : Infinity;
	};
	return [year, year + 1, year - 1].reduce((best, y) => (distance(y) < distance(best) ? y : best));
}

/** A printed month and day at a Pacific `time` (HH:MM), in the year nearest to `now`. */
export function resolveAnnualMonthDay(dateText: string, now: number, time: string): Date | null {
	const date = printedDate(dateText);
	return date && pacificAt(inferLikelyCalendarYear(dateText, now), date.month, date.day, time);
}

export function buildItem(params: BuildItemParams, now: number): NewsItem | null {
	const {
		category,
		source,
		title,
		link,
		pubDate,
		description,
		content,
		verification = 'community',
		town,
		townSlug,
		lat,
		lon,
		topics = [],
		startSource,
		startDay,
		locationText,
		venueId
	} = params;

	const iso = toIsoDate(pubDate);
	// Undated: kept, listed after everything dated (compareByTimestamp), and shown as "undated".
	const timestamp = iso === null ? NaN : Date.parse(iso);
	const deltaDays = (timestamp - now) / (1000 * 60 * 60 * 24);
	if (deltaDays < -MAX_PAST_DAYS || deltaDays > MAX_FUTURE_DAYS) return null;

	const hasCoords = typeof lat === 'number' && typeof lon === 'number';
	return {
		id: `${category}:${slugify(source)}:${slugify(title)}:${slugify(link)}`,
		title,
		link,
		...(iso === null ? {} : { pubDate: iso }),
		timestamp,
		description: description ? excerpt(description) : undefined,
		content: content ? stripHtml(content) : undefined,
		source,
		category: category as NewsItem['category'],
		verification: verification as NewsItem['verification'],
		town,
		townSlug,
		lat: hasCoords ? lat : undefined,
		lon: hasCoords ? lon : undefined,
		locationConfidence: hasCoords ? 'exact' : townSlug ? 'town' : undefined,
		locationEvidence: hasCoords ? source : town ? town : undefined,
		topics,
		...(startSource ? { startSource } : {}),
		...(startDay ? { startDay } : {}),
		...(locationText ? { locationText } : {}),
		...(venueId ? { venueId } : {})
	};
}

export function getTagText(element: Element, tagName: string): string {
	const nodes = element.getElementsByTagName(tagName);
	return nodes.length > 0 ? nodes[0].textContent || '' : '';
}

export function flattenJsonLdEvents(node: unknown): Record<string, unknown>[] {
	if (!node) return [];
	if (Array.isArray(node)) return node.flatMap((entry) => flattenJsonLdEvents(entry));
	if (typeof node !== 'object') return [];
	const obj = node as Record<string, unknown>;
	if (obj['@type'] === 'Event') return [obj];
	if (Array.isArray(obj['@graph'])) return flattenJsonLdEvents(obj['@graph']);
	if (Array.isArray(obj['itemListElement'])) return flattenJsonLdEvents(obj['itemListElement']);
	if (obj['item']) return flattenJsonLdEvents(obj['item']);
	return [];
}

export function buildEventTitle(
	eventName: string,
	dateInput: unknown,
	hasRegistration: boolean
): string {
	const parts = [eventName];
	if (dateInput) {
		const d = new Date(dateInput as string);
		if (Number.isFinite(d.getTime())) {
			parts.push(
				d.toLocaleDateString('en-US', {
					timeZone: PACIFIC,
					month: 'short',
					day: 'numeric',
					year: 'numeric'
				})
			);
		}
	}
	if (hasRegistration) parts.push('Registration open');
	return parts.join(' — ');
}

export function inferTownFromText(text: string): { town?: string; townSlug?: string } {
	const lower = text.toLowerCase();
	if (lower.includes('novato')) return { town: 'Novato', townSlug: 'novato' };
	if (lower.includes('mill valley') || lower.includes('mt. tam') || lower.includes('mt tam')) {
		return { town: 'Mill Valley', townSlug: 'mill-valley' };
	}
	if (lower.includes('fairfax')) return { town: 'Fairfax', townSlug: 'fairfax' };
	if (lower.includes('san rafael')) return { town: 'San Rafael', townSlug: 'san-rafael' };
	if (lower.includes('point reyes')) {
		return { town: 'Point Reyes Station', townSlug: 'point-reyes' };
	}
	if (lower.includes('stinson')) return { town: 'Stinson Beach', townSlug: 'stinson-beach' };
	return {};
}

/** The Dipsea: 7:30 AM on the second Sunday in June. */
export function getDipseaRaceDate(year: number): Date {
	const june1 = new Date(Date.UTC(year, 5, 1)).getUTCDay(); // 0 = Sunday
	return pacificAt(year, 6, 8 + ((7 - june1) % 7), '07:30') as Date;
}

/** A race's day as its title shows it, e.g. "Wed, Apr 7". */
export function raceDay(date: Date): string {
	return date.toLocaleDateString('en-US', {
		timeZone: PACIFIC,
		weekday: 'short',
		month: 'short',
		day: 'numeric'
	});
}

/**
 * One group's live sources, each on its own: a failure is logged and skipped, so the sources that
 * answered keep their items. Rejects only when every one failed.
 */
export async function gatherSources<Source extends { source: string }>(
	sources: readonly Source[],
	scrape: (source: Source) => Promise<NewsItem[]>
): Promise<NewsItem[]> {
	const items: NewsItem[] = [];
	const failures: string[] = [];
	for (const source of sources) {
		try {
			items.push(...(await scrape(source)));
		} catch (err) {
			failures.push(`${source.source}: ${(err as Error).message}`);
		}
	}
	if (failures.length === sources.length) throw new Error(failures.join('; '));
	for (const failure of failures) console.warn(`[WARN] ${failure}`);
	return items;
}
