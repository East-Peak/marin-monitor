import { describe, expect, it } from 'vitest';
import type { TrailHour } from '$lib/api/marin/trail-weather';
import { wordsText } from './chart-readout';
import { dirtStops, trailDirt, type TrailDirt } from './trail-dirt';

const H = 3_600_000;
const NOW = Date.parse('2026-01-10T20:00:00Z'); // Saturday noon PST
const IN = 25.4;

/** 40 dry days, then `rain` as [hours from now, inches an hour]; steady winter drying. */
function weather(rain: [from: number, to: number, inches: number][], et0 = 0.06): TrailHour[] {
	return Array.from({ length: (40 + 8) * 24 }, (_, i) => {
		const h = i - 40 * 24;
		const inches = rain.reduce((a, [f, t, x]) => a + (h >= f && h < t ? x : 0), 0);
		return { atMs: NOW + h * H, rainMm: inches * IN, et0Mm: et0 };
	});
}
const at = (rain: Parameters<typeof weather>[0], et0?: number): TrailDirt =>
	trailDirt(weather(rain, et0), NOW)!;
const says = (d: TrailDirt) => [d.quick, d.slow].map((t) => `${t.state}: ${t.note}`);

describe('trailDirt', () => {
	it('a little rain on dry ground is hero at once, with no mud', () => {
		const d = at([[-4, -2, 0.125]]);
		expect(d.quick.state).toBe('Hero');
		expect(d.slow.state).toBe('Hero');
		expect(d.points.some((p) => p.quick.state === 'Muddy')).toBe(false);
	});

	it('a lot of rain is mud, and more of it is mud for longer', () => {
		const mudHours = (inches: number) =>
			at([[-120, -108, inches / 12]]).points.filter((p) => p.quick.state === 'Muddy').length;
		const [one, two, three] = [1.76, 2.76, 3.76].map(mudHours); // 0.76 in fills the ground
		expect(two - one).toBeGreaterThanOrEqual(22);
		expect(three - two).toBeGreaterThanOrEqual(22);
	});

	it('the same rain on wet ground is mud', () => {
		const wet: [number, number, number] = [-60, -48, 2 / 12];
		expect(at([wet]).quick.state).toBe('Hero');
		expect(at([wet, [-4, -2, 0.125]]).quick.state).toBe('Muddy');
	});

	it('slow trails stay muddy longer, then hold hero longer', () => {
		const d = at([[-72, -60, 0.2]]);
		expect(d.quick.state).toBe('Hero');
		expect(d.slow.state).toBe('Muddy');
		expect(d.slow.note).toBe('until tomorrow');
	});

	it('hero names its last good day, or the rain that ends it', () => {
		expect(at([[-30, -28, 0.2]], 0.08).quick.note).toBe('until tomorrow');
		expect(at([[-6, -4, 0.2]], 0.08).quick.note).toMatch(/^until about \w+day$/);
		const rained = at([
			[-30, -28, 0.2],
			[44, 56, 0.15]
		]);
		expect(rained.quick.state).toBe('Hero');
		expect(rained.quick.note).toBe('until Monday’s rain');
	});

	it('past what the forecast covers it names no day', () => {
		expect(at([[-30, -28, 0.3]], 0.01).slow.note).toBe('for a week or more');
	});

	it('while it rains it never says hero', () => {
		const d = at([[-2, 2, 0.06]]);
		expect(says(d)).toEqual(['Raining: hero once it stops', 'Raining: hero once it stops']);
		expect(at([[-20, 4, 0.2]]).quick.note).toMatch(/^muddy until about \w+day$/);
	});

	it('firm after hero fades; dusty only after a long dry spell', () => {
		expect(says(at([[-20 * 24, -20 * 24 + 12, 0.1]]))[0]).toBe('Firm: hero has faded');
		expect(says(at([], 0.2))).toEqual([
			'Dusty: until the next good rain',
			'Dusty: until the next good rain'
		]);
	});

	it('names a coming hero spell while firm or dusty', () => {
		expect(at([[70, 72, 0.15]], 0.2).quick.note).toMatch(/^hero again about (Tues|Wednes)day$/);
	});

	it('says how much it last rained, and when more is due', () => {
		expect(at([[-120, -108, 0.2]]).rain).toBe('Rain Monday, 2.4 in');
		expect(
			at([
				[-26, -20, 0.1],
				[44, 50, 0.1]
			]).rain
		).toBe('Rain yesterday, 0.6 in · more due Monday');
		expect(at([[-2, 2, 0.06]]).rain).toBe('Raining, 0.2 in so far');
		expect(at([]).rain).toBe('No real rain in 5 weeks');
		expect(at([[-20 * 24, -20 * 24 + 5, 0.1]]).rain).toBe('Rain Dec 21, 0.5 in');
	});

	it('draws the week either side of now, and nothing without enough history', () => {
		const d = at([[-72, -60, 0.2]]);
		expect(d.points[0].atMs).toBe(NOW - 6 * 24 * H);
		expect(d.points.at(-1)!.atMs).toBe(NOW + 6 * 24 * H);
		for (const p of d.points)
			for (const t of [p.quick, p.slow]) {
				expect(t.level).toBeGreaterThanOrEqual(0);
				expect(t.level).toBeLessThanOrEqual(3);
			}
		expect(trailDirt(weather([]).slice(-10 * 24), NOW)).toBeNull();
	});

	it('reads both kinds of trail at a time, and says what is forecast', () => {
		const d = at([[-72, -60, 0.2]]);
		const stops = dirtStops(d);
		const read = (h: number) => wordsText(stops.find((s) => s.at === NOW + h * H)!.words);
		expect(read(0)).toBe('Quick Hero · slow Muddy · Sat 12 PM');
		expect(read(-60)).toBe('Muddy · Thu 12 AM');
		expect(read(3)).toBe('Quick Hero · slow Muddy · Sat 3 PM, forecast');
	});

	it('promises no further than the forecast reaches', () => {
		const short = weather([[-30, -28, 0.3]], 0.01).filter((h) => h.atMs <= NOW + 26 * H);
		expect(trailDirt(short, NOW)!.slow).toEqual({ state: 'Hero', note: 'at least until tomorrow' });
	});

	it('says a week only with a week of forecast behind it', () => {
		const until = (days: number) =>
			trailDirt(
				weather([[-30, -28, 0.3]], 0.01).filter((h) => h.atMs <= NOW + days * 24 * H),
				NOW
			)!.slow.note;
		expect(until(6)).toBe('at least until Friday');
		expect(until(7)).toBe('for a week or more');
	});

	it('hero comes again once the rain has stopped, not during it', () => {
		// Nearly two days of drizzle from tomorrow noon: damp enough for hero, but still raining.
		expect(at([[24, 70, 0.012]], 0.02).quick.note).toMatch(/^hero again about (Tues|Wednes)day$/);
	});

	it('looks a week ahead, and never confuses that day with today', () => {
		const rain = (h: number) =>
			at(
				[
					[-30, -28, 0.3],
					[h, h + 6, 0.15]
				],
				0.01
			).slow.note;
		expect(rain(6 * 24)).toBe('until Friday’s rain');
		expect(rain(6 * 24 + 18)).toBe('until next Saturday’s rain');
		expect(rain(7 * 24 + 6)).toBe('for a week or more');
	});

	it('the readout says raining, never hero, for an hour with rain', () => {
		const stops = dirtStops(at([[-2, 2, 0.06]]));
		const now = stops.find((s) => s.at === NOW)!;
		expect(wordsText(now.words)).toBe('Raining · Sat 12 PM');
		expect(now.spoken).toBe('Raining, Sat 12 PM');
	});

	it('a new storm starts its own total', () => {
		const old: [number, number, number] = [-120, -108, 0.2];
		expect(at([old, [1, 4, 0.1]]).rain).toBe('Raining');
		expect(at([old, [-2, 3, 0.1]]).rain).toMatch(/^Raining, 0\.[23] in so far$/);
	});

	it('steady drizzle counts: it is raining, and it adds up', () => {
		// 0.2 mm an hour for a day.
		const d = at([[-24, 3, 0.2 / IN]]);
		expect(d.quick.state).toBe('Raining');
		expect(d.rain).toBe('Raining, 0.2 in so far');
		expect(at([[-30, -5, 0.2 / IN]]).rain).toBe('Rain today, 0.2 in');
	});

	it('rain before midnight belongs to the day it fell', () => {
		// Now is Saturday noon; each hour's rain is stamped at the hour's end.
		expect(at([[-12, -11, 0.2]]).rain).toBe('Rain yesterday, 0.2 in');
		expect(at([[12, 13, 0.2]]).rain).toBe('No real rain in 5 weeks · some due today');
	});

	it('confirms what starts within the week by the hours after it', () => {
		const late = at([[166, 172, 0.03]]);
		expect(late.rain).toBe('No real rain in 5 weeks · some due next Saturday');
		expect(at([[160, 163, 0.15]], 0.02).quick.note).toMatch(/^hero again about/);
		expect(at([[170, 176, 0.2]]).rain).toBe('No real rain in 5 weeks');
	});
});
