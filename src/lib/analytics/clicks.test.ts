import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actionOfClick, watch } from './clicks';

const at = (path = '/') => new URL(path, 'https://marinmonitor.com');
function clicked(html: string, here = at(), prevented = false) {
	document.body.innerHTML = html;
	const event = new MouseEvent('click', { bubbles: true, cancelable: true });
	let action: ReturnType<typeof actionOfClick> = null;
	document.body.addEventListener(
		'click',
		(e) => {
			if (prevented) e.preventDefault();
			action = actionOfClick(e, here);
			e.preventDefault();
		},
		{ once: true }
	);
	document.getElementById('t')!.dispatchEvent(event);
	return action;
}

beforeEach(() => vi.restoreAllMocks());

describe('the one action a click on a link or a disclosure stands for', () => {
	it('an outbound link: its domain and section, never its words or path', () => {
		expect(
			clicked(
				'<section data-section="news"><a href="https://www.marinij.com/2026/a?x=1"><b id="t">A headline</b></a></section>'
			)
		).toEqual(['outbound_link_clicked', { domain: 'www.marinij.com', section: 'news' }]);
	});

	it.each([
		['<div data-slot="lately">', 'lately'],
		['<section id="map">', 'map'],
		['<div data-cam-viewer>', 'cameras'],
		['<div data-slot="cams">', 'cameras'],
		['<div data-dialog-layer>', 'detail'],
		['<div data-layout="cost"><div data-section="food">', 'cost'],
		['<section data-section="getting-around">', 'getting-around'],
		['<footer>', 'other']
	])('names the section of %s', (open, section) => {
		expect(clicked(`${open}<a id="t" href="https://x.org/">x</a>`)).toEqual([
			'outbound_link_clicked',
			{ domain: 'x.org', section }
		]);
	});

	it('nothing for a link that stayed on the page to open the viewer, or a non-web link', () => {
		expect(clicked('<a id="t" href="https://x.org/">x</a>', at(), true)).toBeNull();
		expect(clicked('<a id="t" href="mailto:a@b.org">x</a>')).toBeNull();
		expect(clicked('<a id="t" href="#map">x</a>')).toBeNull();
		expect(clicked('<a id="t" href="/">x</a>')).toBeNull();
		expect(clicked('<p id="t">x</p>')).toBeNull();
	});

	it('a Fix It Marin report: no domain, place or title', () => {
		expect(
			clicked(
				'<article data-card="fixit"><a id="t" href="https://seeclickfix.com/1">x</a></article>'
			)
		).toEqual(['issue_opened', {}]);
	});

	it('the ways into /map, even once the router has taken the click', () => {
		expect(clicked('<a id="t" class="v2-map-expand" href="/map?c=1">x</a>', at(), true)).toEqual([
			'map_opened',
			{ from: 'expand_link' }
		]);
		expect(clicked('<a id="t" class="v2-map-explore" href="/map">x</a>')).toEqual([
			'map_opened',
			{ from: 'explore_link' }
		]);
	});

	it('a household opened by link or picked on its card', () => {
		expect(clicked('<a id="t" href="/cost/mill-valley#line-rent">x</a>')).toEqual([
			'cost_household_opened',
			{ household: 'mill-valley', via: 'link' }
		]);
		expect(
			clicked('<div data-card="lifestyle"><button id="t" data-town="ross">R</button>')
		).toEqual(['cost_household_opened', { household: 'ross', via: 'picker' }]);
		expect(clicked('<a id="t" href="/cost/ross#section-food">x</a>', at('/cost/ross'))).toBeNull();
	});

	it('not the household already shown', () => {
		expect(
			clicked(
				'<div data-card="lifestyle"><button id="t" data-town="ross" aria-pressed="true">R</button>'
			)
		).toBeNull();
	});

	it('the household as it was before the card redrew for the click', () => {
		document.body.innerHTML =
			'<div data-card="lifestyle"><button id="t" data-town="ross" aria-pressed="false">R</button></div>';
		const button = document.getElementById('t')!;
		// A real click runs the page's handler, and its redraw, before the window hears of it.
		button.addEventListener('click', () => button.setAttribute('aria-pressed', 'true'));
		const send = vi.fn();
		const stop = watch(send);
		button.click();
		button.click();
		stop();
		expect(send.mock.calls).toEqual([
			['cost_household_opened', { household: 'ross', via: 'picker' }]
		]);
	});

	it('a cost line or a compared section opened, never closed', () => {
		const line = (open: string) =>
			`<div data-section="food"><details ${open}><summary id="t">x</summary></details></div>`;
		expect(clicked(line(''), at('/cost/ross'))).toEqual([
			'cost_line_opened',
			{ household: 'ross', section: 'food' }
		]);
		expect(clicked(line('open'), at('/cost/ross'))).toBeNull();
		expect(
			clicked(
				'<details data-compare-section="kids"><summary><span id="t">x</span></summary></details>',
				at('/cost')
			)
		).toEqual(['cost_line_opened', { household: 'compare', section: 'kids' }]);
	});
});
