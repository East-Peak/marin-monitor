import { render, waitFor } from '@testing-library/svelte';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CarsTile from './CarsTile.svelte';

const STORED = readFileSync('tests/e2e/fixtures/driveway.json', 'utf8');
const answer = (body: string, status = 200) =>
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(body, { status }))
	);
const tile = (props = {}) =>
	render(CarsTile, { now: Date.parse('2026-12-22'), ...props }).container;

afterEach(() => vi.unstubAllGlobals());

describe('CarsTile', () => {
	it('leads with the electric share, prints it for every year, and links to the page', async () => {
		answer(STORED);
		const el = tile();
		await waitFor(() => expect(el.querySelector('[data-headline]')?.textContent).toBe('9.6%'));
		expect(el.textContent).toContain('20,533 of 214,976');
		const years = [...el.querySelectorAll('[data-year]')];
		expect(years).toHaveLength(8);
		expect(years[0].textContent).toMatch(/1\.7%.*2019/s);
		expect(years.at(-1)!.textContent).toMatch(/9\.6%.*2026/s);
		expect(el.querySelectorAll('[data-make]')[3].textContent).toMatch(/Tesla.*9,668/s);
		expect(el.querySelector('[data-card-source]')!.textContent).toContain('counted Dec 31, 2025');
		expect(el.querySelector('a')!.getAttribute('href')).toBe('/cars');
	});

	it('is one line on the phone', async () => {
		answer(STORED);
		const el = tile({ line: true });
		await waitFor(() => expect(el.textContent).toContain('9.6% electric'));
		expect(el.querySelector('a')!.getAttribute('href')).toBe('/cars');
		expect(el.querySelector('[data-year]')).toBeNull();
	});

	it.each([
		['a failed read', '', 503],
		['an unreadable one', '{"current":null}', 200]
	])('%s shows no number, and still links to the page', async (_, body, status) => {
		answer(body, status);
		const el = tile();
		await waitFor(() => expect(el.textContent).toContain('unavailable'));
		expect(el.textContent).not.toMatch(/\d%/);
		expect(el.querySelector('a')!.getAttribute('href')).toBe('/cars');
	});
});
