#!/usr/bin/env node

/**
 * Standalone scraper for Marin dog walker rates from Thumbtack.
 * Fetches the Thumbtack dog walking page for San Rafael, CA
 * and extracts pricing from JSON-LD LocalBusiness markup.
 *
 * Computes median walk price and monthly cost at 3 walks/week.
 */

import { put } from '@vercel/blob';
import { proxyFetch } from './shared/proxy-fetch.mjs';
import { withPreservedSuccessfulScrapeMetadata } from './shared/scrape-metadata.mjs';
import { readStored } from './shared/stored-json.mjs';

const BLOB_KEY = 'marin-dog-walker.json';
const MAX_HISTORY = 24; // 2 years at monthly
const THUMBTACK_URL = 'https://www.thumbtack.com/ca/san-rafael/dog-walking/';

const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) {
	console.error('[sync-dog-walker] BLOB_READ_WRITE_TOKEN not set');
	process.exit(1);
}

/** Compute median of numeric array */
function computeMedian(values) {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	if (sorted.length % 2 === 0) {
		return Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;
	}
	return sorted[mid];
}

/**
 * Parse a priceRange string like "$15 - $45" or "$20-$40" into [min, max].
 */
function parsePriceRange(priceRange) {
	if (!priceRange || typeof priceRange !== 'string') return null;

	// Match patterns like "$15 - $45", "$15-$45", "$20 to $40"
	const match = priceRange.match(/\$(\d+(?:\.\d+)?)\s*[-–—to]+\s*\$(\d+(?:\.\d+)?)/i);
	if (match) {
		return {
			min: parseFloat(match[1]),
			max: parseFloat(match[2])
		};
	}

	// Single price like "$25"
	const singleMatch = priceRange.match(/\$(\d+(?:\.\d+)?)/);
	if (singleMatch) {
		const price = parseFloat(singleMatch[1]);
		return { min: price, max: price };
	}

	return null;
}

/**
 * Extract dog walker pricing from Thumbtack page.
 */
async function scrapeDogWalkerRates() {
	console.log('[sync-dog-walker] Fetching Thumbtack page...');
	const res = await proxyFetch(THUMBTACK_URL, {
		headers: {
			'User-Agent':
				'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
			Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
			'Accept-Language': 'en-US,en;q=0.9'
		}
	});

	if (!res.ok) {
		throw new Error(`thumbtack.com returned ${res.status}`);
	}

	const html = await res.text();
	const walkerPrices = [];

	// Strategy 1: Extract JSON-LD LocalBusiness objects
	const jsonLdMatches = html.matchAll(
		/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi
	);
	for (const match of jsonLdMatches) {
		try {
			const ld = JSON.parse(match[1]);
			const items = Array.isArray(ld) ? ld : [ld];
			for (const item of items) {
				if (item['@type'] === 'LocalBusiness' || item['@type'] === 'ProfessionalService') {
					const range = parsePriceRange(item.priceRange);
					if (range) {
						walkerPrices.push({
							name: item.name || 'Unknown',
							min: range.min,
							max: range.max,
							midpoint: Math.round(((range.min + range.max) / 2) * 100) / 100
						});
					}
				}
				// Also check @graph arrays
				if (item['@graph']) {
					for (const graphItem of item['@graph']) {
						if (
							graphItem['@type'] === 'LocalBusiness' ||
							graphItem['@type'] === 'ProfessionalService'
						) {
							const range = parsePriceRange(graphItem.priceRange);
							if (range) {
								walkerPrices.push({
									name: graphItem.name || 'Unknown',
									min: range.min,
									max: range.max,
									midpoint: Math.round(((range.min + range.max) / 2) * 100) / 100
								});
							}
						}
					}
				}
			}
		} catch {
			// Invalid JSON-LD, skip
		}
	}

	// Strategy 2: Look for price patterns in HTML
	if (walkerPrices.length === 0) {
		// Look for price range patterns like "$15 - $45/walk"
		const priceMatches = html.matchAll(
			/\$(\d+(?:\.\d+)?)\s*[-–—]\s*\$(\d+(?:\.\d+)?)\s*(?:\/|per\s+)?(?:walk|visit|hr|hour)?/gi
		);
		for (const match of priceMatches) {
			const min = parseFloat(match[1]);
			const max = parseFloat(match[2]);
			// Dog walking prices are typically $15-$75 per walk
			if (min >= 10 && max <= 100) {
				walkerPrices.push({
					name: 'Unknown (HTML extract)',
					min,
					max,
					midpoint: Math.round(((min + max) / 2) * 100) / 100
				});
			}
		}
	}

	// Strategy 3: Look for individual price mentions
	if (walkerPrices.length === 0) {
		const singlePrices = html.matchAll(/\$(\d+(?:\.\d+)?)\s*(?:\/|per\s+)?(?:walk|visit)/gi);
		for (const match of singlePrices) {
			const price = parseFloat(match[1]);
			if (price >= 10 && price <= 100) {
				walkerPrices.push({
					name: 'Unknown (HTML extract)',
					min: price,
					max: price,
					midpoint: price
				});
			}
		}
	}

	return walkerPrices;
}

async function main() {
	const start = Date.now();
	console.log('[sync-dog-walker] Starting...');

	const walkerPrices = await scrapeDogWalkerRates();
	if (walkerPrices.length === 0) throw new Error('No walker prices on the page');

	const midpoints = walkerPrices.map((w) => w.midpoint);
	const allMins = walkerPrices.map((w) => w.min);
	const allMaxes = walkerPrices.map((w) => w.max);

	const medianWalkPrice = computeMedian(midpoints);
	const avgWalkPrice =
		Math.round((midpoints.reduce((a, b) => a + b, 0) / midpoints.length) * 100) / 100;
	const minWalkPrice = Math.min(...allMins);
	const maxWalkPrice = Math.max(...allMaxes);

	// Monthly cost: 3 walks/week × 4.3 weeks/month
	const walksPerWeek = 3;
	const weeksPerMonth = 4.3;
	const monthlyAt3xWeek = Math.round(medianWalkPrice * walksPerWeek * weeksPerMonth);

	// Read just before the write, so a run that finished meanwhile keeps its entry.
	const existing = await readStored(BLOB_KEY, token);

	// "The Dog" monthly (walks + grooming + food + vet amortized)
	// Dog walker component only — the static item covers the full dog cost
	const monthlyWalkerOnly = monthlyAt3xWeek;
	const nowIso = new Date().toISOString();
	const snapshot = withPreservedSuccessfulScrapeMetadata(
		{
			timestamp: nowIso,
			walkerCount: walkerPrices.length,
			medianWalkPrice,
			avgWalkPrice,
			minWalkPrice,
			maxWalkPrice,
			monthlyAt3xWeek,
			monthlyWalkerOnly,
			scraped: true,
			source: 'thumbtack.com'
		},
		{
			wasLive: true,
			previous: existing.current,
			includeLegacyLastLive: true
		}
	);

	// Append history
	const history = [snapshot, ...existing.history].slice(0, MAX_HISTORY);
	const data = { current: snapshot, history };

	await put(BLOB_KEY, JSON.stringify(data), {
		access: 'private',
		contentType: 'application/json',
		addRandomSuffix: false,
		allowOverwrite: true,
		token
	});

	console.log(
		`[sync-dog-walker] OK: median=$${medianWalkPrice}/walk, avg=$${avgWalkPrice}/walk, range=$${minWalkPrice}-$${maxWalkPrice}, monthly(3x/wk)=$${monthlyAt3xWeek}, ${walkerPrices.length} walkers, source=${snapshot.source}, in ${Date.now() - start}ms`
	);
}

main().catch((err) => {
	console.error('[sync-dog-walker] FATAL:', err);
	process.exit(1);
});
