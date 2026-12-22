/**
 * Shared utilities for server-side scrapers.
 * Ported from scripts/extract-activity-feeds.mjs and scripts/extract-police-logs.mjs
 */
import { DOMParser } from 'linkedom/worker';
import { fetchWithTimeout } from '$lib/server/fetch-utils';
import { stripHtml, decodeEntities } from '../html-text.js';

// DOM-based strip + single-pass entity decode live in ../html-text.js (shared
// with the standalone .mjs scrapers). Re-exported here so existing importers
// (police.ts etc.) are unchanged.
export { stripHtml, decodeEntities };

export function excerpt(raw = '', maxLength = 220): string {
	const text = stripHtml(raw);
	if (text.length <= maxLength) return text;
	return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

export function slugify(raw = ''): string {
	return raw
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/(^-|-$)/g, '');
}

/** The instant a source gives, or null when it gives none we can read: never the time we asked. */
export function toIsoDate(dateInput: unknown): string | null {
	if (!dateInput) return null;
	if (dateInput instanceof Date) {
		return Number.isFinite(dateInput.getTime()) ? dateInput.toISOString() : null;
	}

	const cleaned = String(dateInput)
		.replace(/(\d{1,2}:\d{2})(am|pm)\b/i, '$1 $2')
		.replace(/\s+/g, ' ')
		.trim();
	const date = new Date(cleaned);
	return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export async function safeFetch(url: string, timeoutMs = 15000): Promise<string> {
	const response = await fetchWithTimeout(
		url,
		{
			headers: {
				'User-Agent': 'Mozilla/5.0',
				Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
			}
		},
		timeoutMs
	);
	if (!response.ok) throw new Error(`${url} → ${response.status}`);
	return await response.text();
}

/** When the page says it last changed, or null. Its `Date` header is only when we asked. */
export async function fetchLastModified(url: string): Promise<string | null> {
	try {
		const response = await fetchWithTimeout(
			url,
			{
				method: 'HEAD',
				headers: { 'User-Agent': 'Mozilla/5.0' }
			},
			10000
		);
		return toIsoDate(response.headers.get('last-modified'));
	} catch {
		return null;
	}
}

export function parseXml(xml: string): Document {
	return new DOMParser().parseFromString(xml, 'text/xml') as unknown as Document;
}

export function parseHtml(html: string): Document {
	const sanitized = html
		.replace(/<style[\s\S]*?<\/style>/gi, ' ')
		.replace(/<script(?![^>]*application\/ld\+json)[\s\S]*?<\/script>/gi, ' ');
	return new DOMParser().parseFromString(sanitized, 'text/html') as unknown as Document;
}

export function normalizeWhitespace(raw = ''): string {
	return raw.replace(/\s+/g, ' ').trim();
}

export async function safeParse<T>(label: string, fn: () => Promise<T[]>): Promise<T[]> {
	try {
		return await fn();
	} catch (err) {
		console.warn(`[WARN] ${label}: ${(err as Error).message}`);
		return [];
	}
}
