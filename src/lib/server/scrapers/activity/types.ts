/**
 * Shared types and interfaces for activity scraper sub-modules.
 */
import type { NewsItem } from '$lib/types';

/** A live source with fixed items to fall back on: whether the source itself answered. */
export interface LiveScrape {
	items: NewsItem[];
	answered: boolean;
}

export interface SourceConfig {
	source: string;
	url: string;
	town?: string;
	townSlug?: string;
	lat?: number;
	lon?: number;
	topics?: string[];
	title?: string;
}

export interface EventPageConfig {
	source: string;
	eventName: string;
	url: string;
	category: string;
	town?: string;
	townSlug?: string;
	lat?: number;
	lon?: number;
	topics?: string[];
	datePatterns?: RegExp[];
	regPatterns?: RegExp[];
	regLinkPattern?: RegExp;
	/** An annual event's usual day, for when its page gives none. */
	usualDay?: { date: string; time: string };
	description?: string;
	verification?: string;
}

export interface BuildItemParams {
	category: string;
	source: string;
	title: string;
	link: string;
	pubDate?: string | Date | unknown;
	description?: string;
	content?: string;
	verification?: string;
	town?: string;
	townSlug?: string;
	lat?: number;
	lon?: number;
	topics?: string[];
	startSource?: NewsItem['startSource'];
	startDay?: string;
	locationText?: string;
	venueId?: string;
}
