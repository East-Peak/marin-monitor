import { render } from '@testing-library/svelte';
import { existsSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import ShareTags from './ShareTags.svelte';

const DESCRIPTION =
	'Everything happening in Marin County — news, weather, tides, traffic, and the occasional coyote sighting.';

// A pasted link (X, iMessage, Slack) shows this picture and these words. The crawlers run no
// script and want full addresses, so the tags are plain markup in the server-rendered head.
function tag(key: string): string | null {
	const el = document.head.querySelector(`meta[property="${key}"], meta[name="${key}"]`);
	return el?.getAttribute('content') ?? null;
}

beforeEach(() => {
	document.head.innerHTML = '';
});

describe('ShareTags', () => {
	it('asks for the large picture card and names the picture with its size', () => {
		render(ShareTags, { title: 'Marin Monitor', path: '/' });
		expect(tag('twitter:card')).toBe('summary_large_image');
		expect(tag('og:type')).toBe('website');
		expect(tag('og:site_name')).toBe('Marin Monitor');
		expect(tag('og:image')).toBe('https://marinmonitor.com/share.jpg?v=1');
		expect(tag('twitter:image')).toBe('https://marinmonitor.com/share.jpg?v=1');
		expect(tag('og:image:width')).toBe('1200');
		expect(tag('og:image:height')).toBe('630');
		expect(tag('og:image:alt')).toBeTruthy();
	});

	it('serves the picture as a file of the site', () => {
		expect(existsSync('static/share.jpg')).toBe(true);
	});

	it("keeps the page's own title and the site's description", () => {
		render(ShareTags, {
			title: 'Cost · What it takes to live here · Marin Monitor',
			path: '/cost'
		});
		expect(tag('og:title')).toBe('Cost · What it takes to live here · Marin Monitor');
		expect(tag('twitter:title')).toBe('Cost · What it takes to live here · Marin Monitor');
		expect(tag('og:description')).toBe(DESCRIPTION);
		expect(tag('twitter:description')).toBe(DESCRIPTION);
	});

	it('names the page itself, with a full address', () => {
		render(ShareTags, { title: 'Marin Monitor', path: '/cost/larkspur' });
		expect(tag('og:url')).toBe('https://marinmonitor.com/cost/larkspur');
	});

	it('takes a page-specific description when a page sets one', () => {
		render(ShareTags, { title: 'Map · Marin Monitor', path: '/map', description: 'A map.' });
		expect(tag('og:description')).toBe('A map.');
	});
});
