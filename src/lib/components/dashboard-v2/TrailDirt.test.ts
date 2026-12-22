import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { TrailHour, TrailWeather } from '$lib/api/marin/trail-weather';
import {
	measuredLoading,
	measuredUnavailable,
	measuredValue,
	type Measured
} from '$lib/dashboard/measured';
import TrailDirt from './TrailDirt.svelte';

const H = 3_600_000;
const NOW = Date.parse('2026-01-10T20:00:00Z');
const SOURCE = 'Open-Meteo rain and drying';
/** 2.4 in, three days ago, on dry ground. */
const hours: TrailHour[] = Array.from({ length: 48 * 24 }, (_, i) => {
	const h = i - 40 * 24;
	return { atMs: NOW + h * H, rainMm: h >= -72 && h < -60 ? 5.08 : 0, et0Mm: 0.06 };
});
const show = (measured: Measured<TrailWeather>) =>
	render(TrailDirt, { measured, now: NOW }).container;
const value = (hs = hours) => measuredValue({ hours: hs, checkedAt: NOW }, SOURCE, NOW);

describe('TrailDirt', () => {
	it('gives each kind of trail its state and until when, as an estimate', () => {
		const c = show(value());
		const kind = (id: string) =>
			['[data-state]', '[data-note]'].map((s) =>
				c.querySelector(`[data-kind="${id}"] ${s}`)?.textContent?.trim()
			);
		expect(kind('quick')).toEqual(['Hero', expect.stringMatching(/^until about \w+day$/)]);
		expect(kind('slow')).toEqual(['Muddy', 'until tomorrow']);
		expect(c.querySelector('[data-rain]')?.textContent).toBe('Rain Wednesday, 2.4 in');
		screen.getByRole('heading', { name: 'Trail dirt, estimated' });
		expect(c.textContent).toContain('not a trail report');
	});

	it('the week reads by keyboard, from now', async () => {
		show(value());
		const chart = screen.getByRole('slider', { name: 'Trail dirt, six days back and six ahead' });
		await fireEvent.keyDown(chart, { key: 'ArrowRight' });
		expect(chart.getAttribute('aria-valuetext')).toBe(
			'Quick to dry Hero, slow to dry Muddy, Sat 3 PM, forecast'
		);
	});

	it('the week opens and closes', async () => {
		show(value());
		const button = screen.getByRole('button', { name: 'Show the week' });
		expect(button.getAttribute('aria-expanded')).toBe('false');
		await fireEvent.click(button);
		expect(button.getAttribute('aria-expanded')).toBe('true');
		expect(button.textContent).toBe('Hide the week');
	});

	it('loading, a failed read and too little history never give a state', () => {
		expect(show(measuredLoading(SOURCE)).textContent).toContain('Loading trail dirt');
		for (const m of [measuredUnavailable(SOURCE, 'HTTP 500'), value(hours.slice(30 * 24))]) {
			const c = show(m as Measured<TrailWeather>);
			expect(c.textContent).toContain('Trail dirt unavailable');
			expect(c.querySelector('[data-state]')).toBeNull();
		}
	});
});
