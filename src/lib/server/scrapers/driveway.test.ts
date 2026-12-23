import { describe, expect, it, vi } from 'vitest';
import { computeDriveway, selectReleases } from './driveway';

const RES_2026 = {
	id: 'b459d957-5d94-4b10-999d-770419870364',
	name: '1/1/2026 Vehicle Fuel Type Count by Zip Code',
	datastore_active: true
};
const RESOURCES = [
	RES_2026,
	{
		id: '66b0121e-5eab-4fcf-aa0d-2b1dfb5510ab',
		name: '1/1/2025 Vehicle Fuel Type Count by Zip Code',
		datastore_active: true
	},
	{ id: 'dict', name: 'Data Dictionary', datastore_active: false }
];

type Row = Record<string, string | number>;
const fieldsWith = (zipColumn: string) =>
	['_id', 'Date', zipColumn, 'Model Year', 'Fuel', 'Make', 'Duty', 'Vehicles'].map((id) => ({
		id,
		type: 'text'
	}));
const row = (Make: string, Fuel: string, ModelYear: string, Duty: string, total: number): Row => ({
	Make,
	Fuel,
	'Model Year': ModelYear,
	Duty,
	total,
	as_of: '2025-12-31'
});
const MIX = [
	row('TOYOTA', 'Gasoline', '<2012', 'Light', 150_000),
	row('OTHER/UNK', 'Diesel and Diesel Hybrid', 'Unk', 'Heavy', 30_000),
	row('TESLA', 'Battery Electric', '2024', 'Light', 20_000),
	row('TOYOTA', 'Hybrid Gasoline', '2024', 'Light', 10_000),
	row('TOYOTA', 'Hydrogen Fuel Cell', '2020', 'Light', 50),
	row('FORD', 'plug-in hydrogen', '2025', 'Light', 1)
];
const ZIPS = [
	{ zip: '94920', total: 200_000, electric: 20_000 },
	{ zip: '94924', total: '10051', electric: '100' }
];

const ok = (result: unknown) =>
	new Response(JSON.stringify({ success: true, result }), { status: 200 });

/** The state's API: 2026 spells the column "ZIP Code", 2025 (here) "Zip Code" as 2019–2021 do. */
function ckan(
	overrides: {
		resources?: object[];
		fields?: object[];
		mix?: Row[];
		zips?: Row[];
		failing?: string;
	} = {}
) {
	return vi.fn(async (input: string | URL) => {
		const url = new URL(String(input));
		if (url.pathname.endsWith('/package_show'))
			return ok({ resources: overrides.resources ?? RESOURCES });
		const sql = url.searchParams.get('sql') ?? '';
		const id = url.searchParams.get('resource_id') ?? /FROM "([^"]+)"/.exec(sql)?.[1];
		if (id === overrides.failing) return new Response('down', { status: 503 });
		if (url.pathname.endsWith('/datastore_search'))
			return ok({
				fields: overrides.fields ?? fieldsWith(id === RES_2026.id ? 'ZIP Code' : 'Zip Code'),
				records: []
			});
		return ok({
			records: sql.includes('AS zip') ? (overrides.zips ?? ZIPS) : (overrides.mix ?? MIX)
		});
	});
}
const sqlsOf = (fetchImpl: ReturnType<typeof ckan>) =>
	fetchImpl.mock.calls
		.map(([u]) => new URL(String(u)).searchParams.get('sql'))
		.filter((q): q is string => !!q);

describe('selectReleases', () => {
	it('lists the yearly releases newest first, each year read from its name', () => {
		expect(selectReleases([RESOURCES[1], RESOURCES[2], RES_2026])).toEqual([
			{ id: RES_2026.id, year: 2026 },
			{ id: RESOURCES[1].id, year: 2025 }
		]);
	});

	it('refuses to fall back to an older release when the newest is not queryable', () => {
		const resources = [{ ...RES_2026, datastore_active: false }, RESOURCES[1]];
		expect(() => selectReleases(resources)).toThrow(/2026.*not queryable/);
	});

	it('skips an older release that is not queryable', () => {
		const resources = [RES_2026, { ...RESOURCES[1], datastore_active: false }];
		expect(selectReleases(resources).map((r) => r.year)).toEqual([2026]);
	});

	it('rejects a resource id that is not a UUID before it reaches SQL', () => {
		const resources = [{ ...RES_2026, id: 'x" ; DROP TABLE t; --' }];
		expect(() => selectReleases(resources)).toThrow(/resource id/);
	});

	it('throws when the package has no usable resource', () => {
		expect(() => selectReleases([RESOURCES[2]])).toThrow(/no datastore resource/);
	});
});

describe('computeDriveway', () => {
	it('reads every release, whichever way it spells the ZIP column', async () => {
		const fetchImpl = ckan();
		const { current, history } = await computeDriveway(fetchImpl);
		expect(history.map((h) => h.dataYear)).toEqual([2026, 2025]);
		expect(current.dataYear).toBe(2026);
		expect(current.lastSuccessfulScrapeAt).toBe(current.timestamp);
		const sqls = sqlsOf(fetchImpl);
		expect(sqls.find((q) => q.includes(RES_2026.id))).toContain('"ZIP Code" IN (');
		expect(sqls.find((q) => q.includes(RESOURCES[1].id!))).toContain('"Zip Code" IN (');
	});

	it('asks for Bolinas and the post-office-box ZIPs too', async () => {
		const fetchImpl = ckan();
		await computeDriveway(fetchImpl);
		for (const zip of ['94924', '94912', '94942', '94948', '94977'])
			expect(sqlsOf(fetchImpl)[0]).toContain(`'${zip}'`);
	});

	it('adds the rows up by fuel, make and model year', async () => {
		const { current } = await computeDriveway(ckan());
		expect(current.totalVehicles).toBe(210_051);
		expect(current.asOf).toBe('2025-12-31');
		const byFuel = Object.fromEntries(current.fuelBreakdown.map((f) => [f.fuelType, f.count]));
		expect(byFuel).toEqual({
			gasoline: 150_000,
			'battery-electric': 20_000,
			hybrid: 10_000,
			diesel: 30_000,
			hydrogen: 51
		});
		expect(current.topMakes).toEqual([
			{ make: 'Toyota', count: 160_050 },
			{ make: 'Tesla', count: 20_000 },
			{ make: 'Ford', count: 1 }
		]);
		expect(current.hiddenMakes).toBe(30_000);
		expect(current.funStats).toMatchObject({ tesla: 20_000, hydrogen: 51 });
		expect(current.modelYears).toEqual([
			{ year: '2025', count: 1 },
			{ year: '2024', count: 30_000 },
			{ year: '2020', count: 50 },
			{ year: '<2012', count: 150_000 },
			{ year: 'unknown', count: 30_000 }
		]);
	});

	it('gives each ZIP its vehicles and its electric ones', async () => {
		const { current } = await computeDriveway(ckan());
		expect(current.zips).toEqual([
			{ zip: '94920', total: 200_000, electric: 20_000 },
			{ zip: '94924', total: 10_051, electric: 100 }
		]);
	});

	it('keeps the whole breakdown, one entry per kind of vehicle, a hidden make as null', async () => {
		const { current } = await computeDriveway(ckan());
		expect(current.mix).toHaveLength(MIX.length);
		expect(current.mix.reduce((n, m) => n + m.count, 0)).toBe(current.totalVehicles);
		expect(current.mix[0]).toEqual({
			make: 'Toyota',
			fuelType: 'gasoline',
			modelYear: '<2012',
			duty: 'light',
			count: 150_000
		});
		expect(current.mix[1]).toMatchObject({ make: null, duty: 'heavy', modelYear: 'unknown' });
	});

	it('leaves out an older year it cannot read, and still publishes the newest', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { history } = await computeDriveway(ckan({ failing: RESOURCES[1].id }));
		expect(history.map((h) => h.dataYear)).toEqual([2026]);
	});

	it('publishes the newest without waiting on an older year that hangs', async () => {
		vi.useFakeTimers();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const answer = ckan();
		// Never answers, not even when aborted.
		const fetchImpl = vi.fn((input: string) =>
			decodeURIComponent(input).includes(RESOURCES[1].id!)
				? new Promise<Response>(() => {})
				: answer(input)
		);
		const run = computeDriveway(fetchImpl);
		await vi.advanceTimersByTimeAsync(40_000);
		const settled = await Promise.race([run, Promise.resolve('still waiting')]);
		vi.useRealTimers();
		expect(settled).toMatchObject({ history: [{ dataYear: 2026 }] });
	});

	it('gives each kind of vehicle one count, when two DMV fuels are one of ours', async () => {
		const mix = [
			...MIX,
			row('FORD', 'Natural Gas', '2020', 'Light', 15),
			row('FORD', 'Other', '2020', 'Light', 3)
		];
		const zips = [ZIPS[0], { zip: '94924', total: 10_069, electric: 100 }];
		const { current } = await computeDriveway(ckan({ mix, zips }));
		expect(current.mix.filter((m) => m.fuelType === 'other')).toEqual([
			{ make: 'Ford', fuelType: 'other', modelYear: '2020', duty: 'light', count: 18 }
		]);
	});

	it('throws when the newest year cannot be read', async () => {
		await expect(computeDriveway(ckan({ failing: RES_2026.id }))).rejects.toThrow(/503/);
	});

	it('throws when a column the SQL needs is missing from the resource', async () => {
		const fields = fieldsWith('ZIP Code').filter((f) => f.id !== 'Vehicles');
		await expect(computeDriveway(ckan({ fields }))).rejects.toThrow(/Vehicles/);
	});

	it('throws on an implausible Marin total rather than publishing it', async () => {
		const mix = [row('TOYOTA', 'Gasoline', '2020', 'Light', 1200)];
		await expect(computeDriveway(ckan({ mix }))).rejects.toThrow(/implausible/);
	});

	it('throws when the ZIPs do not add up to the county', async () => {
		await expect(computeDriveway(ckan({ zips: [ZIPS[0]] }))).rejects.toThrow(/ZIPs add up/);
	});

	it('throws when every make is hidden', async () => {
		const mix = [row('OTHER/UNK', 'Gasoline', '2020', 'Light', 210_000)];
		await expect(computeDriveway(ckan({ mix }))).rejects.toThrow(/makes/);
	});

	it('throws when CKAN is down — no hardcoded fallback is ever returned', async () => {
		const fetchImpl = vi.fn(async () => new Response('down', { status: 503 }));
		await expect(computeDriveway(fetchImpl)).rejects.toThrow(/503/);
	});
});
