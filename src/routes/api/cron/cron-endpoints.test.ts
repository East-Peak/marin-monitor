// src/routes/api/cron/cron-endpoints.test.ts
//
// Integration-style tests for the 5 most critical /api/cron/* server-route
// endpoints.  Each endpoint follows the same pattern:
//   1. verifyCronAuth() checks the Authorization header against CRON_SECRET
/* eslint-disable @typescript-eslint/no-explicit-any -- SvelteKit RequestEvent mocks; handlers use a subset of the full interface */
//   2. Call a scraper / external API to get fresh data
//   3. Write result to Vercel Blob via put()
//   4. Return { ok: true, ... } on success, { ok: false, error } on failure
//
// We mock @vercel/blob, $env/dynamic/private, scrapers, fetch-utils, and
// config modules so tests run without network or Vercel credentials.

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ──────────────────────────────────────────────────────────
// Module-level mocks (must precede dynamic imports)
// ──────────────────────────────────────────────────────────

const mockPut = vi.fn();
const mockHead = vi.fn();
const mockFetchWithTimeout = vi.fn();
const mockScrapeGroceryBasket = vi.fn();
const mockBuildCompositeSnapshot = vi.fn();
const mockReadSuccessfulScrapeAt = vi.fn();
const mockWithPreservedSuccessfulScrapeMetadata = vi.fn();
const mockReadBlobFreshnessTimestamp = vi.fn();

vi.mock('@vercel/blob', async (original) => ({
	...(await original<typeof import('@vercel/blob')>()),
	put: mockPut,
	head: mockHead
}));

vi.mock('$env/dynamic/private', () => ({
	env: {
		CRON_SECRET: 'test-cron-secret',
		BLOB_READ_WRITE_TOKEN: 'test-blob-token'
	}
}));

vi.mock('$lib/server/fetch-utils', () => ({
	fetchWithTimeout: mockFetchWithTimeout
}));

vi.mock('$lib/server/scrapers/grocery-basket', () => ({
	scrapeGroceryBasket: mockScrapeGroceryBasket
}));

vi.mock('$lib/server/scrapers/composite', () => ({
	buildCompositeSnapshot: mockBuildCompositeSnapshot
}));

vi.mock('$lib/server/scrape-metadata', () => ({
	readSuccessfulScrapeAt: mockReadSuccessfulScrapeAt,
	withPreservedSuccessfulScrapeMetadata: mockWithPreservedSuccessfulScrapeMetadata
}));

vi.mock('$lib/server/blob-freshness', () => ({
	readBlobFreshnessTimestamp: mockReadBlobFreshnessTimestamp
}));

vi.mock('$lib/config/composite', () => ({
	COMPOSITE_BLOB_KEY: 'marin-composite.json',
	MAX_COMPOSITE_HISTORY: 52
}));

vi.mock('$lib/config/coffee', () => ({
	CAPPUCCINO_BLOB_KEY: 'marin-cappuccino.json',
	COFFEE_INDEX_BLOB_KEY: 'marin-coffee-index.json'
}));

vi.mock('$lib/config/wine', () => ({
	WINE_INDEX_BLOB_KEY: 'marin-wine-index.json'
}));

vi.mock('$lib/config/fitness', () => ({
	FITNESS_BLOB_KEY: 'marin-fitness.json'
}));

vi.mock('$lib/config/schools', () => ({
	SCHOOL_TUITION_BLOB_KEY: 'marin-school-tuition.json'
}));

// ──────────────────────────────────────────────────────────
// Dynamic imports (resolved after mocks are wired)
// ──────────────────────────────────────────────────────────

const { BlobNotFoundError } = await import('@vercel/blob');
const { GET: get311 } = await import('./sync-311/+server');
const { GET: getComposite } = await import('./sync-composite/+server');
const { GET: getGroceryBasket } = await import('./sync-grocery-basket/+server');

// ──────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────

/** Build a minimal RequestEvent-like object for SvelteKit GET handlers. */
function makeEvent(authHeader?: string) {
	const headers = new Headers();
	if (authHeader) {
		headers.set('authorization', authHeader);
	}
	return { request: new Request('https://localhost/api/cron/test', { headers }) } as any;
}

/** Shorthand: event with valid cron auth. */
function authedEvent() {
	return makeEvent('Bearer test-cron-secret');
}

/** Shorthand: event with wrong cron auth. */
function badAuthEvent() {
	return makeEvent('Bearer wrong-secret');
}

/** Shorthand: event with no auth header. */
function noAuthEvent() {
	return makeEvent();
}

/** Build a mock Response that returns JSON. */
function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});
}

// ──────────────────────────────────────────────────────────
// Reset all mocks before each test
// ──────────────────────────────────────────────────────────

beforeEach(() => {
	mockPut.mockReset();
	mockHead.mockReset();
	mockFetchWithTimeout.mockReset();
	mockScrapeGroceryBasket.mockReset();
	mockBuildCompositeSnapshot.mockReset();
	mockReadSuccessfulScrapeAt.mockReset();
	mockWithPreservedSuccessfulScrapeMetadata.mockReset();

	// Default: put always resolves
	mockPut.mockResolvedValue({ url: 'https://blob.test/result.json' });
});

// ══════════════════════════════════════════════════════════
// /api/cron/sync-311
// ══════════════════════════════════════════════════════════

describe('/api/cron/sync-311', () => {
	const sampleApiResponse = {
		issues: [
			{ id: 101, summary: 'Pothole on Miller Ave', status: 'open' },
			{ id: 102, summary: 'Graffiti downtown', status: 'acknowledged' }
		]
	};

	function mockSeeClickFixSuccess() {
		mockFetchWithTimeout.mockResolvedValue(jsonResponse(sampleApiResponse));
	}

	it('returns 401 when Authorization header is missing', async () => {
		const response = await get311(noAuthEvent());
		expect(response.status).toBe(401);
	});

	it('returns 401 when CRON_SECRET is wrong', async () => {
		const response = await get311(badAuthEvent());
		expect(response.status).toBe(401);
	});

	it('returns 200 on successful sync', async () => {
		mockSeeClickFixSuccess();

		const response = await get311(authedEvent());
		expect(response.status).toBe(200);

		const data = await response.json();
		expect(data.ok).toBe(true);
		expect(data.count).toBe(2);
	});

	it('writes to blob storage with correct key', async () => {
		mockSeeClickFixSuccess();

		await get311(authedEvent());

		expect(mockPut).toHaveBeenCalledWith(
			'marin-311.json',
			expect.any(String),
			expect.objectContaining({
				access: 'private',
				contentType: 'application/json',
				token: 'test-blob-token'
			})
		);
	});

	it('handles scraper failure gracefully (returns 500, does not crash)', async () => {
		mockFetchWithTimeout.mockRejectedValue(new Error('SeeClickFix API timeout'));

		const response = await get311(authedEvent());
		expect(response.status).toBe(500);

		const data = await response.json();
		expect(data.ok).toBe(false);
		expect(data.error).toBe('sync failed');
	});

	it('handles non-OK API response gracefully', async () => {
		mockFetchWithTimeout.mockResolvedValue(new Response('Service Unavailable', { status: 503 }));

		const response = await get311(authedEvent());
		expect(response.status).toBe(500);

		const data = await response.json();
		expect(data.ok).toBe(false);
		expect(data.error).toBe('sync failed');
	});
});

// ══════════════════════════════════════════════════════════
// /api/cron/sync-composite
// ══════════════════════════════════════════════════════════

describe('/api/cron/sync-composite', () => {
	const mockSnapshot = {
		timestamp: '2026-04-01T00:00:00Z',
		tiers: [],
		compositeScore: 72,
		marinNumber: {
			total: 245000,
			items: [
				{ name: 'Grocery', source: 'live', value: 87 },
				{ name: 'Wine', source: 'live', value: 42 }
			],
			annualized: 2940000
		}
	};

	function mockCompositeSuccess() {
		// head() for reading individual index blobs — all "not found" is fine
		mockHead.mockRejectedValue(new BlobNotFoundError());
		mockBuildCompositeSnapshot.mockReturnValue(mockSnapshot);
	}

	it('returns 401 when Authorization header is missing', async () => {
		const response = await getComposite(noAuthEvent());
		expect(response.status).toBe(401);
	});

	it('returns 401 when CRON_SECRET is wrong', async () => {
		const response = await getComposite(badAuthEvent());
		expect(response.status).toBe(401);
	});

	it('returns 200 on successful sync', async () => {
		mockCompositeSuccess();

		const response = await getComposite(authedEvent());
		expect(response.status).toBe(200);

		const data = await response.json();
		expect(data.ok).toBe(true);
		expect(data.compositeScore).toBe(72);
		expect(data.marinNumber).toBe(245000);
	});

	it('writes composite blob via put()', async () => {
		mockCompositeSuccess();

		await getComposite(authedEvent());

		expect(mockPut).toHaveBeenCalledWith(
			'marin-composite.json',
			expect.any(String),
			expect.objectContaining({
				access: 'private',
				contentType: 'application/json',
				token: 'test-blob-token'
			})
		);
	});

	it('handles builder failure gracefully (returns 500, does not crash)', async () => {
		mockHead.mockRejectedValue(new BlobNotFoundError());
		mockBuildCompositeSnapshot.mockImplementation(() => {
			throw new Error('Missing required inputs');
		});

		const response = await getComposite(authedEvent());
		expect(response.status).toBe(500);

		const data = await response.json();
		expect(data.ok).toBe(false);
		expect(data.error).toBe('sync failed');
	});
});

// ══════════════════════════════════════════════════════════
// /api/cron/sync-grocery-basket
// ══════════════════════════════════════════════════════════

describe('/api/cron/sync-grocery-basket', () => {
	// COSTDATA Q1 (Stuart, 2026-11-03): Instacart's terms bar automated access.
	it('is stopped: 410, and never scrapes or writes', async () => {
		const response = await getGroceryBasket(authedEvent());
		expect(response.status).toBe(410);
		expect(mockScrapeGroceryBasket).not.toHaveBeenCalled();
		expect(mockPut).not.toHaveBeenCalled();
	});

	it('still checks auth first', async () => {
		expect((await getGroceryBasket(noAuthEvent())).status).toBe(401);
	});
});
