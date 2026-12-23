import { render } from '@testing-library/svelte';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { carsPage, parseDriveway } from '$lib/driveway/view';
import Page from './+page.svelte';

const cars = carsPage(parseDriveway(readFileSync('tests/e2e/fixtures/driveway.json', 'utf8'))!)!;
const view = (c: typeof cars | null) => render(Page, { data: { cars: c } } as never).container;

describe('/cars', () => {
	it('says how many vehicles, how many are electric, and as of when', () => {
		const text = view(cars).textContent!;
		expect(text).toContain('214,976');
		expect(text).toContain('9.6%');
		expect(text).toContain('Dec 31, 2025');
	});

	it('prints every value beside its bar, so no figure is color or hover alone', () => {
		const el = view(cars);
		const years = [...el.querySelectorAll('[data-year]')];
		expect(years).toHaveLength(8);
		expect(years.at(-1)!.textContent).toMatch(/2026.*9\.6%/s);
		expect(el.querySelectorAll('[data-legend] li')).toHaveLength(3);
		expect(el.querySelector('[data-zip="94920"]')!.textContent).toMatch(/Tiburon.*16\.7%/s);
		expect(el.querySelector('[data-make="Toyota"]')!.textContent).toContain('41,508');
	});

	it('says the first count was taken in October 2018, not at the year’s start', () => {
		expect(view(cars).textContent).toContain('Oct 1, 2018');
	});

	it('says the makes leave out the ones the DMV hides', () => {
		expect(view(cars).textContent).toMatch(/43,260.*(hides|doesn’t know)/s);
	});

	it('says which shared ZIP the count leaves out', () => {
		expect(view(cars).textContent).toMatch(/94952/);
	});

	it('lets the keyboard reach the yearly table, which scrolls on a phone', () => {
		const region = view(cars).querySelector('table')!.parentElement!;
		expect(region.tabIndex).toBe(0);
		expect(region.getAttribute('aria-label')).toBeTruthy();
	});

	it('says so when the count can’t be read, with no zero in its place', () => {
		const el = view(null);
		expect(el.querySelector('[data-unavailable]')).not.toBeNull();
		expect(el.textContent).not.toMatch(/\b0\b/);
	});
});
