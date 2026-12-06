import { render } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import DashboardHead from './DashboardHead.svelte';

beforeEach(() => {
	document.head.innerHTML = '';
});

describe('DashboardHead', () => {
	it('shows the large picture card, once, for the root page', () => {
		render(DashboardHead);
		const all = (sel: string) => document.head.querySelectorAll(sel);
		expect(all('meta[name="twitter:card"]')).toHaveLength(1);
		expect(all('meta[name="twitter:card"]')[0]?.getAttribute('content')).toBe(
			'summary_large_image'
		);
		expect(all('meta[property="og:title"]')[0]?.getAttribute('content')).toBe('Marin Monitor');
		expect(all('meta[property="og:image"]')).toHaveLength(1);
		expect(all('meta[property="og:url"]')[0]?.getAttribute('content')).toBe(
			'https://marinmonitor.com/'
		);
		expect(all('meta[name="description"]')).toHaveLength(1);
	});
});
