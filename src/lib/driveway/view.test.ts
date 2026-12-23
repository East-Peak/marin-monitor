import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DrivewayData } from '$lib/types/driveway';
import { carsPage, parseDriveway } from './view';

const text = readFileSync('tests/e2e/fixtures/driveway.json', 'utf8');
const data = JSON.parse(text) as DrivewayData;

describe('parseDriveway', () => {
	it('reads what the job stores', () => {
		expect(parseDriveway(text)?.current?.totalVehicles).toBe(214_976);
	});

	it('is null for the shape stored before the job read ZIPs and model years', () => {
		const { zips: _z, modelYears: _m, ...current } = data.current!;
		expect(parseDriveway(JSON.stringify({ ...data, current }))).toBeNull();
	});

	it('is null for anything unreadable', () => {
		for (const bad of ['', '{', 'null', '{"current":null,"history":[]}'])
			expect(parseDriveway(bad)).toBeNull();
	});
});

describe('carsPage', () => {
	const page = carsPage(data)!;

	it('leads with the fleet and its fully electric share', () => {
		expect(page).toMatchObject({ asOf: '2025-12-31', total: 214_976, electric: 20_533 });
		expect(page.electricPct).toBeCloseTo(9.55, 2);
	});

	it('gives each year its three plug-and-hybrid shares, oldest first, on one scale', () => {
		expect(page.years.map((y) => y.year)).toEqual([2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
		const last = page.years.at(-1)!;
		expect(last.parts.map((p) => [p.key, p.pct])).toEqual([
			['battery-electric', 9.55],
			['plug-in-hybrid', 3.05],
			['hybrid', 8.91]
		]);
		expect(last.electric).toBe(20_533);
		// The largest year fills the track; the rest are in proportion.
		expect(last.parts.reduce((n, p) => n + p.width, 0)).toBeCloseTo(100, 5);
		expect(page.years[0].parts[0].width).toBeLessThan(last.parts[0].width);
	});

	it('groups model years by five, ending where the DMV stops telling them apart', () => {
		expect(page.ages.map((a) => [a.label, a.count])).toEqual([
			['2022–2026', 49_407],
			['2017–2021', 56_178],
			['2012–2016', 45_274],
			['Before 2012', 64_117]
		]);
		expect(page.ages.reduce((n, a) => n + a.count, 0)).toBe(page.total);
	});

	it('shows an unknown model year as its own row, never dropped', () => {
		const current = {
			...data.current!,
			modelYears: [...data.current!.modelYears, { year: 'unknown', count: 7 }]
		};
		expect(carsPage({ ...data, current })!.ages.at(-1)).toMatchObject({
			label: 'Unknown',
			count: 7
		});
	});

	it('ranks ZIPs by electric share, named, leaving out those too small to compare', () => {
		expect(page.zips[0]).toMatchObject({ zip: '94920', place: 'Tiburon, Belvedere' });
		expect(page.zips.map((z) => z.zip)).toContain('94924');
		expect(page.zips.map((z) => z.zip)).not.toContain('94912');
		expect(page.zips.every((z) => z.place && z.total >= 1000)).toBe(true);
		const shares = page.zips.map((z) => z.pct);
		expect(shares).toEqual([...shares].sort((a, b) => b - a));
	});

	it('lists ten makes and says how many are hidden', () => {
		expect(page.makes).toHaveLength(10);
		expect(page.makes[0]).toMatchObject({ make: 'Toyota', count: 41_508, width: 100 });
		expect(page.hiddenMakes).toBe(43_260);
	});
});
