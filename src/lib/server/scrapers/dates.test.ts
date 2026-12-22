/**
 * Source dates are Marin dates. The production server runs on UTC, so every case is read there:
 * a page's wall time or bare date must not become the server's.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchWithTimeout } = vi.hoisted(() => ({ fetchWithTimeout: vi.fn() }));
vi.mock('$lib/server/fetch-utils', () => ({ fetchWithTimeout }));

const helpers = await import('./activity/helpers');
const { dedupeItems } = await import('./activity/dedupe');
const {
	scrapeB17Racing,
	scrapeDipseaHome,
	scrapeDipseaRaceDate,
	scrapeEventPages,
	scrapeWebscorer
} = await import('./activity/endurance');
const { scrapeMarinRowingCalendar, scrapePacificsSchedule } = await import('./activity/sports');
const { parseJsonLdEventPage, parseSinglePageItem } = await import('./activity/parsers');
const { scrapePolice } = await import('./police');
const { fetchLastModified, toIsoDate } = await import('./shared');

const serverZone = process.env.TZ;
beforeAll(() => {
	process.env.TZ = 'UTC';
});
afterAll(() => {
	if (serverZone === undefined) delete process.env.TZ;
	else process.env.TZ = serverZone;
});

/** What each URL answers, by a part of it; anything else is down. */
let pages: Record<string, string | Response>;
beforeEach(() => {
	pages = {};
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	fetchWithTimeout.mockImplementation(async (url: string) => {
		const hit = Object.entries(pages).find(([part]) => url.includes(part));
		if (!hit) return new Response('down', { status: 503 });
		return hit[1] instanceof Response ? hit[1].clone() : new Response(hit[1]);
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const JAN_2 = Date.parse('2027-01-02T20:00:00Z');
const JUN_1 = Date.parse('2027-06-01T12:00:00Z');
const at = (iso: string) => Date.parse(iso);

describe('the server under test runs on UTC', () => {
	it('reads a zone-less time as UTC, as production does', () => {
		expect(new Date('2027-06-15T18:00:00').toISOString()).toBe('2027-06-15T18:00:00.000Z');
	});
});

describe('a date with no year takes the nearest one', () => {
	it.each([
		['Dec 28', JAN_2, 2026],
		['January 6', at('2026-12-21T20:00:00Z'), 2027],
		['March 26-29', at('2026-12-21T20:00:00Z'), 2027],
		// An annual race that has passed rolls forward to the next one.
		['Mar 14', at('2026-12-21T20:00:00Z'), 2027],
		['January 1', at('2026-07-15T19:00:00Z'), 2027],
		['June 22', at('2026-07-15T19:00:00Z'), 2026],
		// 5 PM on December 31 in Marin is already January in UTC.
		['Dec 31', at('2027-01-01T01:00:00Z'), 2026]
	])('%s', (text, now, year) => {
		expect(helpers.inferLikelyCalendarYear(text, now)).toBe(year);
	});

	it('Marin Rowing: a December event read in January stays in the past', async () => {
		pages['marinrowing.org'] = JSON.stringify({
			mainContent:
				'<p><strong>Monday, December 28</strong> Winter Break Row</p><p><strong>Saturday, February 6-7</strong> Annual Ergathon</p>'
		});
		const items = await scrapeMarinRowingCalendar(JAN_2);
		expect(items.map((i) => [i.title, i.pubDate])).toEqual([
			['Winter Break Row', '2026-12-28T20:00:00.000Z'],
			['Annual Ergathon', '2027-02-06T20:00:00.000Z']
		]);
	});
});

describe('Pacific wall times, summer and winter', () => {
	it.each([
		['06/15/2027 6:00PM', JUN_1, '2027-06-16T01:00:00.000Z', 'Tue, Jun 15, 6:00 PM'],
		['01/15/2027 6:00PM', JAN_2, '2027-01-16T02:00:00.000Z', 'Fri, Jan 15, 6:00 PM'],
		// The page has run the two together.
		['06/16/20277:05PM', JUN_1, '2027-06-17T02:05:00.000Z', 'Wed, Jun 16, 7:05 PM']
	])('a Pacifics game at %s', async (when, now, iso, shown) => {
		pages['pacificsbaseball.com/pacifics.asp'] =
			`<table><tr><td bgcolor="#acd8ef"><small>${when.replace(' ', '&nbsp;')}</small></td></tr></table>`;
		const game = (await scrapePacificsSchedule(now)).items.find((i) =>
			i.title.startsWith('Pacifics Home')
		)!;
		expect(game.pubDate).toBe(iso);
		expect(game.title).toBe(`Pacifics Home Game · ${shown}`);
	});

	it('the Pacifics season follows Marin’s month, not UTC’s', () => {
		expect(helpers.getPacificsSeasonYear(at('2027-10-01T02:00:00Z'))).toBe(2027);
	});

	it('B-17 evening races keep their own day and hour', async () => {
		pages['b17racing.com'] = '<p>Summit Shorty Series April 7, June 23</p>';
		const items = await scrapeB17Racing(at('2027-04-01T19:00:00Z'));
		expect(items.map((i) => [i.title, i.pubDate])).toEqual([
			['Summit Shorty Series · Wed, Apr 7', '2027-04-08T01:00:00.000Z'],
			['Summit Shorty Series · Wed, Jun 23', '2027-06-24T01:00:00.000Z']
		]);
	});

	it('the Dipsea starts at 7:30 in Marin on the second Sunday in June', async () => {
		const [race] = await scrapeDipseaRaceDate(at('2027-01-01T01:00:00Z'));
		// Still 2026 in Marin, so 2026's race comes first.
		expect(race.title).toBe('Dipsea Race 2026 · Sunday, June 14, 2026');
		expect(race.pubDate).toBe('2026-06-14T14:30:00.000Z');
	});

	it('a Dipsea post carries its posted time', async () => {
		pages['www.dipsea.org'] =
			'<b>News:</b> text <a href="https://www.dipsea.org/news/1">x</a> <span class=\'date\'>Posted Fri 19 Jun 2026 6:53pm</span>';
		const [post] = await scrapeDipseaHome(at('2026-07-01T00:00:00Z'));
		expect(post.pubDate).toBe('2026-06-20T01:53:00.000Z');
	});

	it('a race page’s bare date is that day in Marin', async () => {
		pages['marintrailstewards.org'] = '<p>Marinduro May 8, 2027</p>';
		pages['insidetrail.run'] =
			'<script type="application/ld+json">{"@type":"Event","startDate":"2027-3-13"}</script>';
		pages['miwok100k.com'] =
			'<script type="application/ld+json">{"@type":"Event","startDate":"2027-05-01T05:00:00"}</script>';
		const { items } = await scrapeEventPages(JAN_2);
		expect(items.map((i) => [i.title.split(' — ').slice(0, 2).join(' — '), i.pubDate])).toEqual([
			['Marinduro — May 8, 2027', '2027-05-08T19:00:00.000Z'],
			['Marin Ultra Challenge — Mar 13, 2027', '2027-03-13T20:00:00.000Z'],
			['Miwok 100K — May 1, 2027', '2027-05-01T12:00:00.000Z']
		]);
	});

	it('the Marin Ultra date is worked out at the run, not when the server started', async () => {
		const {
			items: [item]
		} = await scrapeEventPages(at('2028-01-10T20:00:00Z'));
		expect(item).toMatchObject({ pubDate: '2028-03-14T15:00:00.000Z' });
	});

	it('Webscorer results are held at noon in Marin', async () => {
		pages['webscorer.com'] =
			'<table><tr><td><a href="/race?raceid=1">Stafford XC</a><span id="lbRaceDate">Aug 16, 2026</span></td></tr></table>';
		const [race] = await scrapeWebscorer(at('2026-09-01T00:00:00Z'));
		expect(race.pubDate).toBe('2026-08-16T19:00:00.000Z');
	});

	it('police dates are Marin’s', async () => {
		vi.useFakeTimers({ now: at('2026-07-20T00:00:00Z') });
		pages['fairfax'] = JSON.stringify([
			{ id: 1, date: '2026-07-04T09:51:00', title: { rendered: 'Log' }, link: 'https://x.test/1' },
			// One undated log never costs the others.
			{ id: 3, title: { rendered: 'Undated' }, link: 'https://x.test/3' }
		]);
		pages['cityofmillvalley.gov'] = JSON.stringify({
			Documents: [
				{
					ID: 2,
					DisplayName: 'Calls for Service',
					LastModifiedDateString: 'Jul 06, 2026',
					URL: '/2'
				}
			]
		});
		pages['page/monthly-statistics'] =
			'<a href="https://www.townofrossca.gov/sites/default/files/fileattachments/police/page/283/june.pdf">Town statistics June 2026</a>';
		// The PDF answers with only the time it was asked.
		pages['283/june.pdf'] = new Response('', {
			headers: { date: 'Sun, 19 Jul 2026 23:00:00 GMT' }
		});
		const dates = Object.fromEntries((await scrapePolice()).map((i) => [i.source, i.pubDate]));
		expect(dates).toEqual({
			'Fairfax Police Log': '2026-07-04T16:51:00.000Z',
			'Mill Valley Police Log': '2026-07-06T19:00:00.000Z',
			'Ross Police Statistics': '2026-06-15T19:00:00.000Z'
		});
	});
});

describe('the time we asked is never the source’s own', () => {
	it('an unreadable or missing date is unknown', () => {
		for (const value of [undefined, '', 'not a date', new Date('invalid')])
			expect(toIsoDate(value)).toBeNull();
	});

	it('only Last-Modified dates a page', async () => {
		pages['dated.test'] = new Response('', {
			headers: { 'last-modified': 'Wed, 01 Jul 2026 10:00:00 GMT' }
		});
		pages['asked.test'] = new Response('', { headers: { date: 'Sun, 19 Jul 2026 23:00:00 GMT' } });
		expect(await fetchLastModified('https://dated.test')).toBe('2026-07-01T10:00:00.000Z');
		expect(await fetchLastModified('https://asked.test')).toBeNull();
		expect(await fetchLastModified('https://down.test')).toBeNull();
	});

	it('an undated page is kept, and sorted after every dated item', async () => {
		const hub = { source: 'Hub', category: 'shows', description: 'd' };
		const [undated] = await parseSinglePageItem(
			{ ...hub, title: 'Undated', url: 'https://asked.test' },
			JAN_2
		);
		const [dated] = await parseSinglePageItem(
			{ ...hub, title: 'Dated', url: 'https://dated.test', pubDate: '2026-12-01T00:00:00Z' },
			JAN_2
		);
		expect(undated.timestamp).toBeNaN();
		expect(undated.pubDate).toBeUndefined();
		expect(dedupeItems([undated, dated], JAN_2).map((i) => i.title)).toEqual(['Dated', 'Undated']);
	});

	it('an undated copy never replaces the dated one', async () => {
		const make = (link: string, pubDate?: string) =>
			helpers.buildItem({ category: 'shows', source: 'S', title: 'Same', link, pubDate }, JAN_2)!;
		const kept = dedupeItems(
			[make('https://x.test/a'), make('https://x.test/b', '2026-12-01T00:00:00Z')],
			JAN_2
		);
		expect(kept.map((i) => i.link)).toEqual(['https://x.test/b']);
	});

	it('a calendar event with no date stays listed, undated', async () => {
		pages['calendar.test'] =
			'<script type="application/ld+json">[{"@type":"Event","name":"TBA"},{"@type":"Event","name":"Set","startDate":"2027-01-09T19:00:00"}]</script>';
		const items = await parseJsonLdEventPage(
			{ source: 'S', url: 'https://calendar.test', category: 'shows' },
			JAN_2
		);
		expect(items.map((i) => [i.title, i.pubDate])).toEqual([
			['Set', '2027-01-10T03:00:00.000Z'],
			['TBA', undefined]
		]);
	});
});
