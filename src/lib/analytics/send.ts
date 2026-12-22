/**
 * The whole PostHog client: one anonymous event per POST to our own `/ingest` proxy. No library,
 * cookies, person profiles or queue. Loaded only when a key is set, and it never throws.
 */
import { safeGetItem, safeRemoveItem, safeSetItem } from '$lib/utils/safe-storage';
import { allowed, type EventName, type EventProps } from './events';

const ENDPOINT = '/ingest/i/v0/e/';
const ID_KEY = 'mm_analytics_id';
const TEST_KEY = 'mm_analytics_test';

/** When and where an event happened: read at the call, since this module may still be loading. */
export interface Moment {
	href: string;
	referrer: string;
	at: number;
}

/** Held in memory too, so blocked storage still counts one visitor per page load. */
let visitor: string | null = null;
/** Panels already reported as failing on this page load. */
const reported = new Set<unknown>();

export function send(key: string, event: EventName, props: EventProps, moment: Moment): void {
	try {
		if (optedOut()) return;
		const url = new URL(moment.href);
		const test = testBrowser(url);
		if (navigator.webdriver && !test) return;
		// The wallboard is unattended: its page view counts, nothing on it is anyone's action.
		const display = url.pathname.endsWith('/tv') ? 'tv' : 'web';
		if (display === 'tv' && event !== '$pageview') return;
		const clean = allowed(event, props);
		if (!clean) return;
		if (event === 'data_error_shown') {
			// A panel that is loading or fine says nothing; a failing one is counted once.
			if (!clean.panel || !clean.state || reported.has(clean.panel)) return;
			reported.add(clean.panel);
		}
		const body = {
			api_key: key,
			event,
			distinct_id: visitorId(),
			uuid: uuid(),
			timestamp: new Date(moment.at).toISOString(),
			properties: {
				...clean,
				$current_url: url.origin + url.pathname,
				$pathname: url.pathname,
				$host: url.host,
				...(event === '$pageview' && { $referring_domain: domainOf(moment.referrer) }),
				$process_person_profile: false,
				display,
				env: __ANALYTICS_ENV__,
				release: __ANALYTICS_RELEASE__,
				...(test && { test: true })
			}
		};
		void fetch(ENDPOINT, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
			keepalive: true,
			credentials: 'omit'
		}).catch(() => {});
	} catch {
		// Analytics may lose an event; it may never break the page.
	}
}

function optedOut(): boolean {
	const signals = navigator as Navigator & { globalPrivacyControl?: boolean };
	return signals.doNotTrack === '1' || signals.globalPrivacyControl === true;
}

/** `?analytics_test=1` marks this browser until `?analytics_test=0`. */
function testBrowser(url: URL): boolean {
	const asked = url.searchParams.get('analytics_test');
	if (asked === '1') safeSetItem(TEST_KEY, '1');
	if (asked === '0') safeRemoveItem(TEST_KEY);
	return safeGetItem(TEST_KEY) === '1';
}

function visitorId(): string {
	visitor ??= safeGetItem(ID_KEY) ?? uuid();
	safeSetItem(ID_KEY, visitor);
	return visitor;
}

function uuid(): string {
	try {
		return crypto.randomUUID();
	} catch {
		// Old or locked-down browsers; an id only has to be unlikely to repeat.
		return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
			const n = Math.floor(Math.random() * 16);
			return (c === 'x' ? n : (n & 3) | 8).toString(16);
		});
	}
}

function domainOf(referrer: string): string {
	try {
		return new URL(referrer).hostname || '$direct';
	} catch {
		return '$direct';
	}
}
