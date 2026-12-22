/**
 * The whole PostHog client: one anonymous event per POST to our own `/ingest` proxy. No library,
 * cookies, person profiles or queue. Loaded only when a key is set, and it never throws.
 */
import { safeGetItem, safeRemoveItem, safeSetItem } from '$lib/utils/safe-storage';
import { allowed, HOUSEHOLDS, type EventName, type EventProps } from './events';

const ENDPOINT = '/ingest/i/v0/e/';
const ID_KEY = 'mm_analytics_id';
const TEST_KEY = 'mm_analytics_test';
const VISIT_KEY = 'mm_analytics_visit';
const TV_VISIT_KEY = 'mm_analytics_visit_tv';
const VISIT_IDLE_MS = 30 * 60_000;
const VISIT_MAX_MS = 24 * 60 * 60_000;
/** Our own pages. Any other path is what somebody typed or a mangled link, and may say where. */
const PAGES = new Set([
	'/',
	'/map',
	'/tv',
	'/cost',
	...HOUSEHOLDS.map((household) => `/cost/${household}`)
]);

/** When and where an event happened: read at the call, since this module may still be loading. */
export interface Moment {
	href: string;
	referrer: string;
	at: number;
}

/** Held in memory too, so blocked storage still counts one visitor per page load. */
let visitor: string | null = null;
/** Held in memory too, for the same reason. */
const visits = new Map<string, Visit>();
/** Panels already reported as failing on this page load. */
const reported = new Set<unknown>();

interface Visit {
	id: string;
	start: number;
	last: number;
}

export function send(key: string, event: EventName, props: EventProps, moment: Moment): void {
	try {
		if (optedOut()) return;
		const url = new URL(moment.href);
		const test = testBrowser(url);
		if (navigator.webdriver && !test) return;
		const path = pageOf(url.pathname);
		// The wallboard is unattended: its page view counts, nothing on it is anyone's action.
		const display = path === '/tv' ? 'tv' : 'web';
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
				$current_url: url.origin + path,
				$pathname: path,
				$host: url.host,
				...(event === '$pageview' && { $referring_domain: domainOf(moment.referrer) }),
				$process_person_profile: false,
				// PostHog would otherwise place the visitor in a city, from the address it drops.
				$geoip_disable: true,
				$session_id: visitId(display, moment.at),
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

/**
 * One visit: events less than half an hour apart. PostHog needs its id to begin with the start
 * time (UUID version 7) and to last no longer than a day. The wallboard keeps its own, which its
 * six-hourly reloads don't end and which never stretches a person's.
 */
function visitId(display: 'tv' | 'web', now: number): string {
	const key = display === 'tv' ? TV_VISIT_KEY : VISIT_KEY;
	const idle = display === 'tv' ? VISIT_MAX_MS : VISIT_IDLE_MS;
	let visit = visits.get(key);
	try {
		visit = JSON.parse(safeGetItem(key) ?? 'null') ?? visit;
	} catch {
		// Altered storage: keep the one in memory.
	}
	if (!visit?.id || !(now - visit.last < idle && now - visit.start < VISIT_MAX_MS)) {
		const time = now.toString(16).padStart(12, '0');
		const id = `${time.slice(0, 8)}-${time.slice(8)}-7${uuid().slice(15)}`;
		visit = { id, start: now, last: now };
	}
	visit.last = now;
	visits.set(key, visit);
	safeSetItem(key, JSON.stringify(visit));
	return visit.id;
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

function pageOf(pathname: string): string {
	const path = pathname.replace(/(.)\/$/, '$1');
	return PAGES.has(path) ? path : '/[other]';
}

function domainOf(referrer: string): string {
	try {
		return new URL(referrer).hostname || '$direct';
	} catch {
		return '$direct';
	}
}
