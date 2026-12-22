import type { Handle } from '@sveltejs/kit';
import { reportJobRun } from '$lib/server/job-report';
import { preloadAsset } from '$lib/server/preload';

export const handle: Handle = async ({ event, resolve }) => {
	const response = await resolve(event, { preload: preloadAsset });
	await reportJobRun(event.request, response.status);
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
	response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
	response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
	response.headers.set('Cross-Origin-Resource-Policy', 'same-site');
	// CSP is handled by SvelteKit's kit.csp config (svelte.config.js) with nonce-based script-src
	return response;
};
