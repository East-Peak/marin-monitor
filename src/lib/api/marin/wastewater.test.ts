import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./fetch-helpers', () => ({ fetchWithTimeout: vi.fn() }));

import { fetchWithTimeout } from './fetch-helpers';
import { readWastewaterOrThrow } from './wastewater';

const mockFetch = vi.mocked(fetchWithTimeout);
const reply = (data: unknown, ok = true, status = 200) =>
	({ ok, status, json: async () => data }) as Response;
/** The weekly levels' answer; CDC's three yes/no datasets answer separately (`rare`). */
let levels: Response;
let rare: Record<string, Response | Error>;
const respond = (data: unknown, ok = true, status = 200) => (levels = reply(data, ok, status));
const params = (dataset: string) =>
	new URL(String(mockFetch.mock.calls.find(([url]) => String(url).includes(dataset))![0]))
		.searchParams;
const row = (over: Record<string, unknown> = {}) => ({
	site: 'ID:121',
	week_end: '2026-12-12',
	pathogen_target: 'SARS-CoV-2',
	site_wval_category: 'High',
	...over
});

const MEASLES = 'akvg-8vrb';
const MPOX = 'xpxn-rzgz';
const H5 = 'mtpu-urpp';
const sample = (over: Record<string, unknown> = {}) => ({
	site: '121',
	pcr_target: 'mev_wt',
	pcr_target_detect: 'no',
	sample_collect_date: '2026-12-14',
	...over
});

beforeEach(() => {
	vi.clearAllMocks();
	rare = { [MEASLES]: reply([]), [MPOX]: reply([]), [H5]: reply([]) };
	mockFetch.mockImplementation(async (url) => {
		const id = Object.keys(rare).find((d) => String(url).includes(d));
		const answer = id ? rare[id] : levels;
		if (answer instanceof Error) throw answer;
		return answer;
	});
});

describe('readWastewaterOrThrow (CDC weekly levels)', () => {
	it('asks for the exact county: a loose match also returns Marinette, Wisconsin', async () => {
		respond([row()]);
		await readWastewaterOrThrow();
		expect(params('atcp-73re').get('$where')).toBe(
			"state_territory='California' AND counties_served='Marin'"
		);
	});

	it("keeps CDC's level word for word, by plant, virus and week", async () => {
		respond([
			row(),
			row({ site: 'ID:118', pathogen_target: 'Influenza A virus', site_wval_category: 'Very Low' }),
			row({ pathogen_target: 'RSV', week_end: '2026-12-05T00:00:00.000' })
		]);
		const read = await readWastewaterOrThrow({ now: () => 5 });
		expect(read).toMatchObject({
			checkedAt: 5,
			weeks: [
				{ plant: 'novato', virus: 'covid', weekEnd: '2026-12-12', level: 'High' },
				{ plant: 'central', virus: 'flu-a', weekEnd: '2026-12-12', level: 'Very Low' },
				{ plant: 'novato', virus: 'rsv', weekEnd: '2026-12-05', level: 'High' }
			]
		});
	});

	it('drops a week with no usable level, and rows for plants or viruses not shown', async () => {
		respond([
			row(),
			row({ site_wval_category: null, week_end: '2026-12-05' }),
			row({ site_wval_category: 'Limited Data', week_end: '2026-11-28' }),
			row({ site: 'ID:2139' }),
			row({ pathogen_target: 'Measles' }),
			row({ week_end: 'soon' }),
			row({ week_end: '2026-13-05' }),
			row({ week_end: '2026-02-30' })
		]);
		expect((await readWastewaterOrThrow()).weeks).toHaveLength(1);
	});

	it.each([
		['an HTTP error', [], false],
		['a body that is not a list', { error: true }, true],
		['no usable rows', [], true]
	])('throws on %s, so a failed read is never shown as no virus', async (_, body, ok) => {
		respond(body, ok, ok ? 200 : 503);
		await expect(readWastewaterOrThrow()).rejects.toThrow();
	});
});

describe('readWastewaterOrThrow (CDC yes/no tests)', () => {
	const NOW = Date.parse('2026-12-22T20:00:00Z');
	const read = async () => (await readWastewaterOrThrow({ now: () => NOW })).rare;

	it('asks each test for Marin samples from the last five weeks', async () => {
		respond([row()]);
		await read();
		for (const dataset of [MEASLES, MPOX, H5])
			expect(params(dataset).get('$where')).toBe(
				"state_territory='ca' AND counties_served='Marin' AND sample_collect_date>='2026-11-17'"
			);
	});

	it('keeps found and not found, by plant and day', async () => {
		respond([row()]);
		rare[MEASLES] = reply([sample(), sample({ site: '118', sample_collect_date: '2026-12-08' })]);
		rare[H5] = reply([sample({ pcr_target: 'fluav a h5', pcr_target_detect: 'yes' })]);
		expect(await read()).toEqual([
			{
				id: 'measles',
				samples: [
					{ plant: 'novato', date: '2026-12-14', found: false },
					{ plant: 'central', date: '2026-12-08', found: false }
				]
			},
			{ id: 'mpox', samples: [] },
			{ id: 'h5', samples: [{ plant: 'novato', date: '2026-12-14', found: true }] }
		]);
	});

	it('reads both mpox clades, and drops other targets, plants, answers and dates', async () => {
		respond([row()]);
		rare[MPOX] = reply([
			sample({ pcr_target: 'hmpxv clade i', pcr_target_detect: 'yes' }),
			sample({ pcr_target: 'hmpxv clade ii' }),
			sample({ pcr_target: 'nvo', pcr_target_detect: 'yes' }),
			sample({ pcr_target: 'hmpxv clade i', site: '120' }),
			sample({ pcr_target: 'hmpxv clade i', pcr_target_detect: 'inconclusive' }),
			sample({ pcr_target: 'hmpxv clade i', sample_collect_date: '2026-02-30' })
		]);
		expect((await read())[1].samples?.map((s) => s.found)).toEqual([true, false]);
	});

	it('a failed test is unread, not clear, and hides neither the others nor the levels', async () => {
		respond([row()]);
		rare[MEASLES] = new Error('timeout');
		rare[MPOX] = reply([], false, 503);
		rare[H5] = reply([sample({ pcr_target: 'fluav a h5', pcr_target_detect: 'yes' })]);
		const all = await readWastewaterOrThrow({ now: () => NOW });
		expect(all.weeks).toHaveLength(1);
		expect(all.rare.map((t) => t.samples?.length ?? null)).toEqual([null, null, 1]);
	});
});
