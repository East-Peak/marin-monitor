/**
 * The actions that are a click on a link or a `<details>`: read in one place rather than at every
 * anchor. A click is a person's, so no refresh or restored setting can arrive here.
 */
import type { EventName, EventProps, LinkSection } from './events';
import type { track } from './index';

type Action = [EventName, EventProps];

/** The Lifestyle card's household picker. */
const PICKER = '[data-card="lifestyle"] button[data-town]';

export function watch(send: typeof track): () => void {
	// The card redraws between the page's handler and the window, so the picker is read on the way
	// down, while it still says which household was showing. Everything else is read on the way
	// back up, after the page has had the chance to claim the click.
	const listener = (down: boolean) => (event: MouseEvent) => {
		try {
			const picker = event.target instanceof Element && event.target.closest(PICKER) !== null;
			if (picker !== down) return;
			const action = actionOfClick(event, new URL(location.href));
			if (action) send(...action);
		} catch {
			// Never in the way of the click.
		}
	};
	const [down, up] = [listener(true), listener(false)];
	window.addEventListener('click', down, true);
	window.addEventListener('click', up);
	return () => {
		window.removeEventListener('click', down, true);
		window.removeEventListener('click', up);
	};
}

export function actionOfClick(event: MouseEvent, here: URL): Action | null {
	const target = event.target instanceof Element ? event.target : null;
	if (!target) return null;
	const link = target.closest('a[href]');
	if (link) return linkAction(link, event.defaultPrevented, here);

	const summary = target.closest('summary');
	const details = summary?.parentElement;
	if (details instanceof HTMLDetailsElement) return disclosureAction(details, here);

	const picked = target.closest(PICKER);
	// Pressing the household already shown opens nothing.
	return picked && picked.getAttribute('aria-pressed') !== 'true'
		? ['cost_household_opened', { household: picked.getAttribute('data-town'), via: 'picker' }]
		: null;
}

function linkAction(link: Element, claimed: boolean, here: URL): Action | null {
	const to = new URL(link.getAttribute('href')!, here);
	if (!/^https?:$/.test(to.protocol)) return null;
	if (to.host !== here.host) {
		// Claimed: the page stayed put (a camera tile opening the viewer).
		if (claimed) return null;
		if (link.closest('[data-card="fixit"]')) return ['issue_opened', {}];
		return ['outbound_link_clicked', { domain: to.hostname, section: sectionOf(link) }];
	}
	// Our own links are claimed by the router, so `claimed` says nothing about them.
	if (to.pathname === here.pathname) return null;
	if (to.pathname === '/map') {
		const from = link.matches('.v2-map-expand')
			? 'expand_link'
			: link.matches('.v2-map-explore')
				? 'explore_link'
				: 'link';
		return ['map_opened', { from }];
	}
	const household = to.pathname.match(/^\/cost\/([a-z-]+)$/)?.[1];
	return household ? ['cost_household_opened', { household, via: 'link' }] : null;
}

/** Opening only: at the click, `open` still says what it was. */
function disclosureAction(details: HTMLDetailsElement, here: URL): Action | null {
	if (details.open) return null;
	const compared = details.getAttribute('data-compare-section');
	if (compared) return ['cost_line_opened', { household: 'compare', section: compared }];
	const household = here.pathname.match(/^\/cost\/([a-z-]+)$/)?.[1];
	const section = details.closest('[data-section]')?.getAttribute('data-section');
	return household && section ? ['cost_line_opened', { household, section }] : null;
}

/** The first match wins: the Cost pages have their own `data-section`s. */
const PLACES: readonly [string, LinkSection][] = [
	['[data-slot="lately"]', 'lately'],
	['[data-cam-viewer], [data-slot="cams"], [data-slot="cam-wall"]', 'cameras'],
	['[data-dialog-layer]', 'detail'],
	['[data-layout="cost"], [data-layout="cost-compare"]', 'cost'],
	['#map', 'map']
];

function sectionOf(link: Element): string {
	const place = PLACES.find(([selector]) => link.closest(selector));
	return place?.[1] ?? link.closest('[data-section]')?.getAttribute('data-section') ?? 'other';
}
