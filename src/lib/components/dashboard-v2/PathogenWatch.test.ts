import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { RareRead, WastewaterRead, WastewaterWeek } from '$lib/api/marin/wastewater';
import {
	measuredLoading,
	measuredUnavailable,
	measuredValue,
	type Measured
} from '$lib/dashboard/measured';
import PathogenWatch from './PathogenWatch.svelte';

const NOW = Date.parse('2026-12-22T20:00:00Z');
const show = (
	measured: Measured<WastewaterRead>,
	rare: Measured<RareRead> = measuredLoading('CDC wastewater tests')
) => render(PathogenWatch, { measured, rare, now: NOW }).container;
const weeks: WastewaterWeek[] = [
	{ plant: 'novato', virus: 'covid', weekEnd: '2026-12-12', level: 'High' },
	{ plant: 'novato', virus: 'covid', weekEnd: '2026-12-05', level: 'Low' }
];

describe('PathogenWatch', () => {
	it('names the plant and the level, and says its blocks are weeks', () => {
		const c = show(measuredValue({ weeks, checkedAt: NOW }, 'CDC wastewater levels', NOW));
		expect(c.textContent).toContain('8 weeks to Dec 12');
		expect(c.textContent).toContain('Each block is one week');
		const novato = c.querySelector('[data-virus="covid"] [data-plant="novato"]');
		expect(novato?.querySelector('.level')?.textContent).toBe('High');
		expect(novato?.querySelectorAll('.strip i')).toHaveLength(8);
		expect(c.textContent).toContain("It isn't a count of sick people");
	});

	it('each strip reads week by week, by keyboard as by mouse', async () => {
		show(measuredValue({ weeks, checkedAt: NOW }, 'CDC wastewater levels', NOW));
		const strip = screen.getByRole('slider', { name: 'COVID, Novato: 8 weeks to Dec 12' });
		await fireEvent.keyDown(strip, { key: 'ArrowLeft' });
		expect(strip.getAttribute('aria-valuetext')).toBe('Low · week ending Dec 5');
		expect(strip.querySelector('[data-readout]')?.textContent).toBe('Low · week ending Dec 5');
		await fireEvent.keyDown(strip, { key: 'ArrowLeft' });
		expect(strip.getAttribute('aria-valuetext')).toBe('No level · week ending Nov 28');
	});

	const levels = () => measuredValue({ weeks, checkedAt: NOW }, 'CDC wastewater levels', NOW);
	const h5 = (found: boolean) =>
		measuredValue<RareRead>(
			{
				tests: [{ id: 'h5', samples: [{ plant: 'novato', date: '2026-12-14', found }] }],
				checkedAt: NOW
			},
			'CDC wastewater tests',
			NOW
		);

	it('a rarer virus shows a row only while it is found, and says what a hit means', () => {
		const c = show(levels(), h5(true));
		const row = c.querySelector('[data-rare="h5"]');
		expect(row?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
			'Bird flu (H5) found in Novato, Dec 14'
		);
		expect(c.textContent).toContain('not a confirmed case');
		expect(c.textContent).toContain('animals or milk');
	});

	it('a clear test stays in one quiet line', () => {
		const c = show(levels(), h5(false));
		expect(c.querySelector('[data-rare]')).toBeNull();
		expect(c.querySelector('[data-rare-quiet]')?.textContent).toContain('bird flu (H5)');
		expect(c.textContent).not.toContain('not a confirmed case');
	});

	it('a hit shows even when the weekly levels fail, and the levels when the tests do', () => {
		const down = show(measuredUnavailable('CDC wastewater levels', 'not responding'), h5(true));
		expect(down.querySelector('[data-rare="h5"]')).not.toBeNull();
		expect(down.textContent).toContain('Wastewater levels unavailable');
		const clear = show(measuredUnavailable('CDC wastewater levels', 'not responding'), h5(false));
		expect(clear.querySelector('[data-rare-quiet]')?.textContent).toContain('bird flu (H5)');
		const c = show(levels(), measuredUnavailable('CDC wastewater tests', 'not responding'));
		expect(c.querySelectorAll('[data-virus]')).toHaveLength(3);
		expect(c.querySelector('[data-rare-quiet]')?.textContent).toBe(
			'No current result: measles, mpox, bird flu (H5).'
		);
	});

	it('a failed read says unavailable, never a level', () => {
		const c = show(measuredUnavailable('CDC wastewater levels', 'not responding'));
		expect(c.textContent).toContain('Wastewater levels unavailable');
		expect(c.querySelector('[data-virus]')).toBeNull();
	});

	it('says when it is loading', () => {
		expect(show(measuredLoading('CDC wastewater levels')).textContent).toContain('Loading');
	});
});
