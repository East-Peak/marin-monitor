/**
 * What the page calls. Kept tiny: the home page has a JavaScript budget, so the sender and its
 * allowlist load only when `PUBLIC_POSTHOG_KEY` is set. Unset, analytics is fully off.
 */
import { env } from '$env/dynamic/public';
import type { EventName, EventProps } from './events';

export function track(event: EventName, props: EventProps = {}): void {
	const key = env.PUBLIC_POSTHOG_KEY;
	if (!key || typeof window === 'undefined') return;
	const moment = { href: location.href, referrer: document.referrer, at: Date.now() };
	void import('./send').then(({ send }) => send(key, event, props, moment)).catch(() => {});
}

/**
 * One click on the map can reach several pins, each handler replacing the last one's selection:
 * only the last is counted, the one left open.
 */
export function oncePerClick<A extends unknown[]>(count: (...args: A) => void) {
	let latest: A | null = null;
	return (...args: A): void => {
		// The map calls every handler of a click in one task.
		if (!latest)
			queueMicrotask(() => {
				const picked = latest!;
				latest = null;
				count(...picked);
			});
		latest = args;
	};
}

/** Counts clicks on links and disclosures; returns the way to stop. */
export function watchClicks(): () => void {
	let stop = () => {};
	let stopped = false;
	if (env.PUBLIC_POSTHOG_KEY)
		void import('./clicks')
			.then(({ watch }) => {
				if (!stopped) stop = watch(track);
			})
			.catch(() => {});
	return () => {
		stopped = true;
		stop();
	};
}
