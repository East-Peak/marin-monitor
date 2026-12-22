/**
 * Activity scraper orchestrator.
 * Thin aggregation layer that imports per-source scrapers and merges results.
 */
import type { NewsItem } from '$lib/types';
import { safeParse } from '../shared';
import { scrapeShowRssFeeds, scrapeShowCalendars, scrapeShowsHubs } from './shows';
import {
	scrapeWebscorer,
	scrapeEventPages,
	scrapeDipseaHome,
	scrapeDipseaRaceDate,
	scrapeB17Racing,
	scrapeNorcalRaces
} from './endurance';
import {
	scrapePacificsSchedule,
	scrapeSportsHubs,
	scrapePrepHubs,
	scrapeRedwoodBarkSports,
	scrapeMarinRowingCalendar
} from './sports';
import { scrapeFarmMarkets, scrapePointReyesCheese } from './farm';
import { scrapeFishingPages, scrapeFishingFeeds } from './outdoors';
import { dedupeItems } from './dedupe';
import type { LiveScrape } from './types';

/**
 * Throws when no live source answered. The fixed links (hub, market and regulation pages, the
 * computed Dipsea date) are always there, so they say nothing about whether the scrape worked.
 */
export async function scrapeActivity(): Promise<NewsItem[]> {
	const now = Date.now();
	const collected: NewsItem[] = [];
	let answered = 0;

	/** A live source: a failure is logged and skipped, an answer is counted. */
	async function live(label: string, scrape: (now: number) => Promise<NewsItem[] | LiveScrape>) {
		try {
			const result = await scrape(now);
			const scraped = Array.isArray(result) ? { items: result, answered: true } : result;
			collected.push(...scraped.items);
			if (scraped.answered) answered += 1;
		} catch (err) {
			console.warn(`[WARN] ${label}: ${(err as Error).message}`);
		}
	}
	async function fixed(label: string, scrape: (now: number) => Promise<NewsItem[]>) {
		collected.push(...(await safeParse(label, () => scrape(now))));
	}

	// Shows & music
	await live('Show RSS feeds', scrapeShowRssFeeds);
	await live('Show calendars', scrapeShowCalendars);
	await fixed('Shows hubs', scrapeShowsHubs);

	// Endurance & cycling
	await live('Webscorer', scrapeWebscorer);
	await live('Event pages', scrapeEventPages);
	await live('Dipsea', scrapeDipseaHome);
	await fixed('Dipsea race date', scrapeDipseaRaceDate);
	await live('B-17 Racing', scrapeB17Racing);
	await live('NorCal MTB', scrapeNorcalRaces);

	// Sports & prep
	await live('Marin Rowing', scrapeMarinRowingCalendar);
	await live('Redwood Bark', scrapeRedwoodBarkSports);
	await fixed('Prep hubs', scrapePrepHubs);
	await live('Pacifics schedule', scrapePacificsSchedule);
	await fixed('Sports hubs', scrapeSportsHubs);

	// Farm & market
	await fixed('Farm markets', scrapeFarmMarkets);
	await live('Pt Reyes Cheese', scrapePointReyesCheese);

	// Outdoors & fishing
	await fixed('Fishing pages', scrapeFishingPages);
	await live('Fishing/farm feeds', scrapeFishingFeeds);

	if (answered === 0) throw new Error('No live activity source answered');
	return dedupeItems(collected, now);
}
