import { defineConfig, devices } from '@playwright/test';

/**
 * Only the SSR spec's server reads a server-side news snapshot (DASH-FLIP1). It runs on its
 * own port; every other spec's server has no seed, so their per-test browser fixtures apply.
 * It is a dev server so Svelte reports hydration mismatches.
 */
const SSR_SPEC = /(dashboard-v2|map-explore)-ssr\.spec\.ts/;
const SSR_PORT = 4174;
/**
 * The Lifestyle Index's specs run against its own preview with the flag on and an engine-written
 * seed (LIFE2); every other server has the flag off, as production does. The cars page's spec
 * runs there too, since it starts from Cost.
 */
const LIFESTYLE_SPEC = /(lifestyle.*|[\\/]cars)\.spec\.ts/;
const LIFESTYLE_PORT = 4175;
/** The date that server believes it is: between the seed's run and the first 2027 change. */
export const LIFESTYLE_NOW = '2026-12-21T20:00:00.000Z';
const LIFESTYLE_ENV = {
	NEWS_SNAPSHOT_FIXTURE: '/dev/null',
	NWS_ALERTS_FIXTURE: '/dev/null',
	LIFESTYLE_INDEX: 'on',
	LIFESTYLE_HIGHLIGHTS: 'on',
	LIFESTYLE_FIXTURE: 'tests/e2e/fixtures/lifestyle-index.json',
	DRIVEWAY_FIXTURE: 'tests/e2e/fixtures/driveway.json'
};
/**
 * The phone audit (MOBILE1): `@phone` tests run on an iPhone (WebKit) and a Pixel (Chromium),
 * against a preview with production's flags, the lifestyle seed and a populated news snapshot
 * dated against the clock, so nothing is measured empty. Every other project skips them.
 */
const PHONE = /@phone/;
const PHONE_PORT = 4176;
/** The quick check that every map draws, against the phone server's seeded data. */
const MAP_DRAWS_SPEC = /map-draws\.spec\.ts/;
/** Analytics' own server: the only one with a (fake) PostHog key; the spec intercepts `/ingest`. */
const ANALYTICS_SPEC = /analytics\.spec\.ts/;
const ANALYTICS_PORT = 4177;
export const PHONE_NEWS = 'tests/e2e/fixtures/.phone-news.json';
const PHONE_ALERTS = 'tests/e2e/fixtures/.phone-alerts.json';

export default defineConfig({
	testDir: './tests/e2e',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 1 : undefined,
	reporter: 'html',
	use: {
		baseURL: 'http://localhost:4173',
		trace: 'on-first-retry'
	},
	projects: [
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'] },
			testIgnore: [SSR_SPEC, LIFESTYLE_SPEC, MAP_DRAWS_SPEC, ANALYTICS_SPEC],
			grepInvert: PHONE
		},
		{
			name: 'lifestyle',
			use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${LIFESTYLE_PORT}` },
			testMatch: LIFESTYLE_SPEC,
			grepInvert: PHONE
		},
		{
			name: 'ssr',
			use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${SSR_PORT}` },
			testMatch: SSR_SPEC,
			grepInvert: PHONE
		},
		{
			name: 'analytics',
			use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${ANALYTICS_PORT}` },
			testMatch: ANALYTICS_SPEC
		},
		{
			name: 'map-draws',
			use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PHONE_PORT}` },
			testMatch: MAP_DRAWS_SPEC
		},
		{
			name: 'phone-webkit',
			use: { ...devices['iPhone 13'], baseURL: `http://localhost:${PHONE_PORT}` },
			grep: PHONE
		},
		{
			name: 'phone-chromium',
			use: { ...devices['Pixel 7'], baseURL: `http://localhost:${PHONE_PORT}` },
			grep: PHONE
		}
	],
	webServer: [
		{
			command: 'npm run preview',
			url: 'http://localhost:4173',
			// No SSR seed, even with a local Blob token: an empty "snapshot" fails the read, so
			// the first paint is client-loaded exactly as before DASH-FLIP1.
			// No server advisories either (MOBILE1): specs stub NWS in the browser.
			env: { NEWS_SNAPSHOT_FIXTURE: '/dev/null', NWS_ALERTS_FIXTURE: '/dev/null' },
			// Never reuse: a server started without this env (or another app on the port) would
			// serve live SSR news or the wrong page. A busy port fails loudly instead.
			reuseExistingServer: false
		},
		{
			command: `npx vite preview --port ${LIFESTYLE_PORT} --strictPort`,
			url: `http://localhost:${LIFESTYLE_PORT}`,
			env: {
				...LIFESTYLE_ENV,
				E2E_SERVER_NOW: LIFESTYLE_NOW,
				NODE_OPTIONS: '--import ./tests/e2e/fixtures/server-clock.mjs'
			},
			reuseExistingServer: false
		},
		{
			command: `npx vite dev --port ${SSR_PORT} --strictPort`,
			url: `http://localhost:${SSR_PORT}`,
			env: {
				NEWS_SNAPSHOT_FIXTURE: 'tests/e2e/fixtures/news-snapshot-producer.json',
				// A read that succeeded with no advisories: the seeded page is publicly cacheable.
				NWS_ALERTS_FIXTURE: 'tests/e2e/fixtures/nws-alerts-none.json'
			},
			reuseExistingServer: false,
			timeout: 120_000
		},
		{
			command: `node tests/e2e/fixtures/phone-news.mjs ${PHONE_NEWS} ${PHONE_ALERTS} && npx vite preview --port ${PHONE_PORT} --strictPort`,
			url: `http://localhost:${PHONE_PORT}`,
			// Advisories from a seed too (the browser's NWS read is routed to the same file).
			env: {
				...LIFESTYLE_ENV,
				NEWS_SNAPSHOT_FIXTURE: PHONE_NEWS,
				NWS_ALERTS_FIXTURE: PHONE_ALERTS
			},
			reuseExistingServer: false
		},
		{
			command: `npx vite preview --port ${ANALYTICS_PORT} --strictPort`,
			url: `http://localhost:${ANALYTICS_PORT}`,
			env: {
				...LIFESTYLE_ENV,
				E2E_SERVER_NOW: LIFESTYLE_NOW,
				NODE_OPTIONS: '--import ./tests/e2e/fixtures/server-clock.mjs',
				NEWS_SNAPSHOT_FIXTURE: 'tests/e2e/fixtures/news-snapshot-producer.json',
				NWS_ALERTS_FIXTURE: 'tests/e2e/fixtures/nws-alerts-none.json',
				PUBLIC_POSTHOG_KEY: 'phc_e2e'
			},
			reuseExistingServer: false
		}
	]
});
