import { describe, expect, it } from 'vitest';
import type { RareSample, RareTest, WastewaterWeek } from '$lib/api/marin/wastewater';
import { wordsText } from './chart-readout';
import { pathogenRows, rareResults, weekStops } from './pathogens';

const week = (weekEnd: string, over: Partial<WastewaterWeek> = {}): WastewaterWeek => ({
	plant: 'novato',
	virus: 'covid',
	weekEnd,
	level: 'High',
	...over
});
const at = (iso: string) => Date.parse(iso);
const covid = (weeks: WastewaterWeek[], now: number) => pathogenRows(weeks, now)[0].plants[0];

describe('pathogenRows', () => {
	it('lists every virus at both plants, newest level first, and never a county number', () => {
		const rows = pathogenRows(
			[
				week('2026-12-05', { level: 'Low' }),
				week('2026-12-12'),
				week('2026-12-12', { plant: 'central', level: 'Moderate' })
			],
			at('2026-12-22T20:00:00Z')
		);
		expect(rows.map((r) => r.label)).toEqual(['COVID', 'Flu A', 'RSV']);
		expect(rows[0].plants.map((p) => [p.name, p.text, p.current])).toEqual([
			['Novato', 'High', true],
			['Central Marin', 'Moderate', true]
		]);
		expect(rows[1].plants[0]).toMatchObject({ text: 'No level reported', current: false });
	});

	it('draws eight calendar weeks to the newest one, a missing week left blank', () => {
		const { strip } = covid(
			[week('2026-12-12'), week('2026-11-28', { level: 'Low' }), week('2026-10-17')],
			at('2026-12-22T20:00:00Z')
		);
		expect(strip.map((s) => s.weekEnd)).toEqual([
			'2026-10-24',
			'2026-10-31',
			'2026-11-07',
			'2026-11-14',
			'2026-11-21',
			'2026-11-28',
			'2026-12-05',
			'2026-12-12'
		]);
		expect(strip.map((s) => s.level)).toEqual([null, null, null, null, null, 'Low', null, 'High']);
	});

	it('calls a level current for 14 Pacific days after its week ends, then dates it, then drops it', () => {
		const weeks = [week('2026-12-12')];
		expect(covid(weeks, at('2026-12-27T07:59:00Z'))).toMatchObject({ text: 'High', current: true });
		expect(covid(weeks, at('2026-12-27T08:00:00Z'))).toMatchObject({
			text: 'Was High, week ending Dec 12',
			current: false
		});
		expect(covid(weeks, at('2027-01-10T08:00:00Z'))).toMatchObject({
			text: 'No current data, last reported Dec 12',
			current: false,
			strip: []
		});
	});

	it("dates a plant's level when it is a week behind the other plant", () => {
		const rows = pathogenRows(
			[week('2026-12-12'), week('2026-12-05', { plant: 'central', level: 'Low' })],
			at('2026-12-15T20:00:00Z')
		);
		expect(rows[0].plants[1].text).toBe('Low, week ending Dec 5');
	});
});

describe('weekStops', () => {
	it('reads each block as its level and its week, and a blank one as no level', () => {
		const stops = weekStops([
			{ weekEnd: '2026-12-05', level: 'Very High' },
			{ weekEnd: '2026-12-12', level: null }
		]);
		expect(stops.map((s) => [s.at, wordsText(s.words)])).toEqual([
			[0.5, 'Very High · week ending Dec 5'],
			[1.5, 'No level · week ending Dec 12']
		]);
	});
});

describe('rareResults', () => {
	const NOW = at('2026-12-22T20:00:00Z');
	const s = (plant: RareSample['plant'], date: string, found = false): RareSample => ({
		plant,
		date,
		found
	});
	const clean = [s('novato', '2026-12-14'), s('central', '2026-12-08')];
	const tests = (over: Partial<Record<RareTest['id'], RareSample[] | null>> = {}): RareTest[] =>
		(['measles', 'mpox', 'h5'] as const).map((id) => ({ id, samples: clean, ...pick(over, id) }));
	const pick = (over: Partial<Record<RareTest['id'], RareSample[] | null>>, id: RareTest['id']) =>
		id in over ? { samples: over[id]! } : {};

	it('one quiet line when nothing is found, dated by plant', () => {
		expect(rareResults(tests(), NOW)).toEqual({
			found: [],
			quiet: [
				'Also tested, not found: measles, mpox, bird flu (H5). Latest samples: Novato Dec 14, Central Marin Dec 8.'
			]
		});
	});

	it('a hit gets its own row, and leaves the quiet line', () => {
		const { found, quiet } = rareResults(
			tests({ h5: [s('novato', '2026-12-14', true), s('central', '2026-12-08')] }),
			NOW
		);
		expect(found).toEqual([
			{ id: 'h5', label: 'Bird flu (H5)', plants: [{ id: 'novato', text: 'Novato, Dec 14' }] }
		]);
		expect(quiet[0]).toContain('not found: measles, mpox. ');
	});

	it('says when later samples at that plant are clean; another plant does not count', () => {
		const row = (samples: RareSample[]) => rareResults(tests({ h5: samples }), NOW).found[0].plants;
		expect(row([s('novato', '2026-12-10', true), s('novato', '2026-12-14')])).toEqual([
			{ id: 'novato', text: 'Novato, Dec 10, not since' }
		]);
		expect(row([s('novato', '2026-12-07', true), s('central', '2026-12-08')])).toEqual([
			{ id: 'novato', text: 'Novato, Dec 7' }
		]);
	});

	it('a found clade outranks a clean one from the same sample', () => {
		const mpox = [s('novato', '2026-12-14'), s('novato', '2026-12-14', true)];
		expect(rareResults(tests({ mpox }), NOW).found[0].plants[0].text).toBe('Novato, Dec 14');
	});

	it('clears a hit after four weeks without another', () => {
		const last = (date: string) =>
			rareResults(tests({ h5: [s('novato', date, true), ...clean] }), NOW).found.length;
		expect(last('2026-11-24')).toBe(1);
		expect(last('2026-11-23')).toBe(0);
	});

	it('never calls an unread or lapsed test clear', () => {
		const { found, quiet } = rareResults(
			tests({ measles: null, mpox: [s('novato', '2026-11-20')] }),
			NOW
		);
		expect(found).toEqual([]);
		expect(quiet).toEqual([
			'Also tested, not found: bird flu (H5). Latest samples: Novato Dec 14, Central Marin Dec 8.',
			'No current result: measles, mpox.'
		]);
	});

	it('tests with different latest samples are dated apart', () => {
		const { quiet } = rareResults(tests({ h5: [s('novato', '2026-12-10')] }), NOW);
		expect(quiet).toEqual([
			'Also tested, not found: measles, mpox. Latest samples: Novato Dec 14, Central Marin Dec 8.',
			'Also tested, not found: bird flu (H5). Latest samples: Novato Dec 10.'
		]);
	});
});
