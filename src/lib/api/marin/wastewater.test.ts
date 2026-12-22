import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./fetch-helpers', () => ({ fetchWithTimeout: vi.fn() }));

import { fetchWithTimeout } from './fetch-helpers';
import { readWastewaterOrThrow } from './wastewater';

const mockFetch = vi.mocked(fetchWithTimeout);
const respond = (data: unknown, ok = true, status = 200) =>
	mockFetch.mockResolvedValueOnce({ ok, status, json: async () => data } as Response);
const row = (over: Record<string, unknown> = {}) => ({
	site: 'ID:121',
	week_end: '2026-12-12',
	pathogen_target: 'SARS-CoV-2',
	site_wval_category: 'High',
	...over
});

beforeEach(() => vi.clearAllMocks());

describe('readWastewaterOrThrow (CDC weekly levels)', () => {
	it('asks for the exact county: a loose match also returns Marinette, Wisconsin', async () => {
		respond([row()]);
		await readWastewaterOrThrow();
		const where = new URL(String(mockFetch.mock.calls[0][0])).searchParams.get('$where');
		expect(where).toBe("state_territory='California' AND counties_served='Marin'");
	});

	it("keeps CDC's level word for word, by plant, virus and week", async () => {
		respond([
			row(),
			row({ site: 'ID:118', pathogen_target: 'Influenza A virus', site_wval_category: 'Very Low' }),
			row({ pathogen_target: 'RSV', week_end: '2026-12-05T00:00:00.000' })
		]);
		const read = await readWastewaterOrThrow({ now: () => 5 });
		expect(read).toEqual({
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
