/**
 * Generic feed/page parsers used by multiple activity scraper sub-modules.
 * These handle RSS, Atom, JSON-LD, single-page, and event-page patterns.
 */
import type { NewsItem } from '$lib/types';
import { stripHtml, safeFetch, fetchLastModified, parseXml } from '../shared';
import type { EventPageConfig, LiveScrape } from './types';
import {
	buildItem,
	getTagText,
	flattenJsonLdEvents,
	buildEventTitle,
	resolveAnnualMonthDay
} from './helpers';
import { printedInstant } from '../pacific-dates';
import { compareSoonest } from '$lib/news/order';
import { pacificDate, parsePacificWallTime } from '$lib/dashboard/pacific-time';

export async function parseRssFeed(
	config: {
		source: string;
		url: string;
		town?: string;
		townSlug?: string;
		lat?: number;
		lon?: number;
		category: string;
		topics?: string[];
		venueId?: string;
		/** The calendar publishes each show's date as its pubDate's UTC day (Rancho Nicasio). */
		pubDateIsShowDay?: boolean;
	},
	now: number
): Promise<NewsItem[]> {
	const xml = await safeFetch(config.url);
	const doc = parseXml(xml);
	const items: NewsItem[] = [];
	for (const item of [...doc.querySelectorAll('item')]) {
		const title = stripHtml(getTagText(item, 'title'));
		const link = stripHtml(getTagText(item, 'link'));
		const pubDate = getTagText(item, 'pubDate');
		const description = getTagText(item, 'description');
		const content = getTagText(item, 'content:encoded') || description;
		const newsItem = buildItem(
			{
				category: config.category,
				source: config.source,
				title,
				link,
				pubDate,
				description,
				content,
				verification: 'community',
				town: config.town,
				townSlug: config.townSlug,
				lat: config.lat,
				lon: config.lon,
				topics: config.topics,
				venueId: config.venueId,
				...(config.pubDateIsShowDay ? showDayOf(pubDate) : {})
			},
			now
		);
		if (newsItem) items.push(newsItem);
	}
	return items;
}

/** A pubDate whose UTC day is the show's date: that day, with no time claimed. */
function showDayOf(pubDate: string): Pick<NewsItem, 'startSource' | 'startDay'> {
	const t = Date.parse(pubDate);
	return Number.isFinite(t)
		? { startSource: 'calendar', startDay: new Date(t).toISOString().slice(0, 10) }
		: {};
}

/**
 * JSON-LD's `startDate` as the event's start: a bare date is a day, not a midnight; a time with
 * no zone is the calendar's own (Pacific) wall time, never the server's (Codex NEWSPIN1 #4).
 */
function jsonLdStart(
	startDate: unknown
): Pick<NewsItem, 'startSource' | 'startDay'> & { at?: string } {
	if (typeof startDate !== 'string') return {};
	if (/^\d{4}-\d{2}-\d{2}$/.test(startDate))
		return { startSource: 'startDate', startDay: startDate };
	const floating = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(startDate);
	const t = floating ? parsePacificWallTime(startDate.slice(0, 16)) : Date.parse(startDate);
	return t !== null && Number.isFinite(t)
		? { startSource: 'startDate', at: new Date(t).toISOString() }
		: {};
}

/**
 * The event's own location words: its place's name and street address. A virtual place says so,
 * and a place given but unreadable is never "no location" (Codex NEWSPIN1 #1).
 */
function jsonLdLocationText(location: unknown): string | undefined {
	const places = Array.isArray(location) ? location : [location];
	const virtual = places.some(
		(p) => p && typeof p === 'object' && (p as { '@type'?: unknown })['@type'] === 'VirtualLocation'
	);
	if (virtual) return 'Virtual location';
	const place = places[0];
	if (typeof place === 'string') return stripHtml(place) || 'Location not readable';
	if (!place || typeof place !== 'object') return undefined;
	const { name, address } = place as { name?: unknown; address?: unknown };
	const street =
		typeof address === 'string'
			? address
			: (address as { streetAddress?: unknown } | undefined)?.streetAddress;
	const parts = [name, street]
		.filter((p): p is string => typeof p === 'string')
		.map((p) => stripHtml(p))
		.filter(Boolean);
	return parts.length ? parts.join(' · ') : 'Location not readable';
}

export async function parseAtomFeed(
	config: {
		source: string;
		url: string;
		category: string;
		town?: string;
		townSlug?: string;
		lat?: number;
		lon?: number;
		topics?: string[];
	},
	now: number
): Promise<NewsItem[]> {
	const xml = await safeFetch(config.url);
	const doc = parseXml(xml);
	const items: NewsItem[] = [];
	for (const entry of [...doc.querySelectorAll('entry')]) {
		const title = stripHtml(entry.querySelector('title')?.textContent || '');
		const link =
			entry.querySelector('link[rel="alternate"]')?.getAttribute('href') ||
			entry.querySelector('link')?.getAttribute('href') ||
			'';
		const pubDate =
			entry.querySelector('published')?.textContent || entry.querySelector('updated')?.textContent;
		const description =
			entry.querySelector('summary')?.textContent ||
			entry.querySelector('content')?.textContent ||
			'';
		const content = entry.querySelector('content')?.textContent || description;
		const newsItem = buildItem(
			{
				category: config.category,
				source: config.source,
				title,
				link,
				pubDate,
				description,
				content,
				verification: 'official',
				town: config.town,
				townSlug: config.townSlug,
				lat: config.lat,
				lon: config.lon,
				topics: config.topics
			},
			now
		);
		if (newsItem) items.push(newsItem);
	}
	return items;
}

export async function parseJsonLdEventPage(
	config: {
		source: string;
		url: string;
		category: string;
		town?: string;
		townSlug?: string;
		lat?: number;
		lon?: number;
		verification?: string;
		topics?: string[];
		limit?: number;
		venueId?: string;
	},
	now: number
): Promise<NewsItem[]> {
	const html = await safeFetch(config.url);
	const scripts = [
		...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)
	];
	const events: Record<string, unknown>[] = [];
	for (const match of scripts) {
		try {
			const parsed = JSON.parse(match[1].trim());
			events.push(...flattenJsonLdEvents(parsed));
		} catch {
			// skip malformed
		}
	}

	const limit = config.limit ?? 10;
	const today = pacificDate(now);
	return (
		events
			.map((event) => {
				const { at, ...start } = jsonLdStart(event.startDate);
				return buildItem(
					{
						category: config.category,
						source: config.source,
						title: stripHtml((event.name as string) || 'Upcoming event'),
						link: (event.url as string) || config.url,
						pubDate: at || (event.startDate as string) || (event.endDate as string),
						description: stripHtml((event.description as string) || ''),
						content: stripHtml(
							[
								(event.location as Record<string, unknown>)?.name,
								(event.organizer as Record<string, unknown>)?.name,
								event.eventAttendanceMode,
								event.eventStatus
							]
								.filter(Boolean)
								.join(' · ') as string
						),
						verification: config.verification || 'community',
						town: config.town,
						townSlug: config.townSlug,
						lat: config.lat,
						lon: config.lon,
						topics: config.topics,
						venueId: config.venueId,
						locationText: jsonLdLocationText(event.location),
						...start
					},
					now
				);
			})
			.filter((item): item is NewsItem => item !== null)
			// A date-only show lasts all of its Pacific day (Codex NEWSPIN1 #5); an undated one stays.
			.filter((item) =>
				item.startDay ? item.startDay >= today : !(item.timestamp < now - 24 * 60 * 60 * 1000)
			)
			.sort(compareSoonest)
			.slice(0, limit)
	);
}

export async function parseSinglePageItem(
	config: {
		source: string;
		category: string;
		title: string;
		url: string;
		description: string;
		town?: string;
		townSlug?: string;
		lat?: number;
		lon?: number;
		verification?: string;
		topics?: string[];
		pubDate?: string;
	},
	now: number
): Promise<NewsItem[]> {
	const effectivePubDate = config.pubDate ?? (await fetchLastModified(config.url));
	const item = buildItem(
		{
			category: config.category,
			source: config.source,
			title: config.title,
			link: config.url,
			pubDate: effectivePubDate,
			description: config.description,
			verification: config.verification || 'community',
			town: config.town,
			townSlug: config.townSlug,
			lat: config.lat,
			lon: config.lon,
			topics: config.topics
		},
		now
	);
	return item ? [item] : [];
}

/** A race page's JSON-LD date: a bare date is that Pacific day; a time is read as `jsonLdStart` does. */
function eventInstant(value: unknown): Date | null {
	if (typeof value !== 'string') return null;
	if (!/T\d/.test(value)) return printedInstant(value);
	const { at } = jsonLdStart(value);
	return at ? new Date(at) : null;
}

export async function parseEventPage(config: EventPageConfig, now: number): Promise<LiveScrape> {
	const {
		source,
		eventName,
		url,
		category,
		town,
		townSlug,
		lat,
		lon,
		topics = [],
		datePatterns = [],
		regPatterns = [],
		regLinkPattern,
		usualDay,
		description: staticDesc,
		verification = 'community'
	} = config;

	const fallbackDate = usualDay && resolveAnnualMonthDay(usualDay.date, now, usualDay.time);

	let html: string;
	try {
		html = await safeFetch(url);
	} catch {
		if (fallbackDate || staticDesc) {
			const item = buildItem(
				{
					category,
					source,
					title: buildEventTitle(eventName, fallbackDate, false),
					link: url,
					pubDate: fallbackDate,
					description: staticDesc || `Official ${eventName} event page.`,
					verification,
					town,
					townSlug,
					lat,
					lon,
					topics
				},
				now
			);
			return { items: item ? [item] : [], answered: false };
		}
		return { items: [], answered: false };
	}

	// Try JSON-LD first
	const jsonLdScripts = [
		...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)
	];
	for (const match of jsonLdScripts) {
		try {
			const parsed = JSON.parse(match[1].trim());
			const events = flattenJsonLdEvents(parsed);
			if (events.length > 0) {
				const event = events[0];
				const date = eventInstant(event.startDate) ?? eventInstant(event.endDate);
				const hasReg = regPatterns.some((p) => p.test(html));
				const item = buildItem(
					{
						category,
						source,
						title: buildEventTitle(eventName, date, hasReg),
						link: (event.url as string) || url,
						pubDate: date,
						description: stripHtml((event.description as string) || '') || staticDesc,
						verification,
						town,
						townSlug,
						lat,
						lon,
						topics
					},
					now
				);
				return { items: item ? [item] : [], answered: true };
			}
		} catch {
			// malformed JSON-LD
		}
	}

	// Regex fallback
	const pageText = stripHtml(html);
	const printed = datePatterns.map((pattern) => pageText.match(pattern)?.[1]);
	const extractedDate =
		printed.map((text) => (text ? printedInstant(text) : null)).find(Boolean) ?? fallbackDate;

	const hasReg = regPatterns.some((p) => p.test(html));
	let link = url;
	if (regLinkPattern) {
		const linkMatch = html.match(regLinkPattern);
		if (linkMatch) link = linkMatch[1];
	}

	const item = buildItem(
		{
			category,
			source,
			title: buildEventTitle(eventName, extractedDate, hasReg),
			link,
			pubDate: extractedDate,
			description: staticDesc || `Official ${eventName} event page.`,
			verification,
			town,
			townSlug,
			lat,
			lon,
			topics
		},
		now
	);
	return { items: item ? [item] : [], answered: true };
}

export async function parseFilteredFeedCategory(
	config: {
		url: string;
		source: string;
		category: string;
		town?: string;
		townSlug?: string;
		keywords: string[];
		topics?: string[];
	},
	now: number
): Promise<NewsItem[]> {
	const items = await parseRssFeed(
		{
			source: config.source,
			url: config.url,
			category: config.category,
			town: config.town,
			townSlug: config.townSlug,
			topics: config.topics
		},
		now
	);
	return items.filter((item) => {
		const haystack = `${item.title} ${item.description || ''} ${item.content || ''}`.toLowerCase();
		return config.keywords.some((keyword) => haystack.includes(keyword));
	});
}
