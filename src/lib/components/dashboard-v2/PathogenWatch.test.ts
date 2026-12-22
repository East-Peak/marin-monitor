import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { WastewaterRead, WastewaterWeek } from '$lib/api/marin/wastewater';
import {
	measuredLoading,
	measuredUnavailable,
	measuredValue,
	type Measured
} from '$lib/dashboard/measured';
import PathogenWatch from './PathogenWatch.svelte';

const NOW = Date.parse('2026-12-22T20:00:00Z');
const show = (measured: Measured<WastewaterRead>) =>
	render(PathogenWatch, { measured, now: NOW }).container;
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
		expect(c.textContent).toContain("High doesn't mean unusual");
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

	it('a failed read says unavailable, never a level', () => {
		const c = show(measuredUnavailable('CDC wastewater levels', 'not responding'));
		expect(c.textContent).toContain('Wastewater levels unavailable');
		expect(c.querySelector('[data-virus]')).toBeNull();
	});

	it('says when it is loading', () => {
		expect(show(measuredLoading('CDC wastewater levels')).textContent).toContain('Loading');
	});
});
