/**
 * National Park Service alerts adapter
 *
 * Fetches active alerts for Marin-area parks:
 * - pore: Point Reyes National Seashore
 * - muwo: Muir Woods National Monument
 * - goga: Golden Gate National Recreation Area
 *
 * Uses the free NPS API (DEMO_KEY works, but rate-limited).
 * Get a real key at: https://www.nps.gov/subjects/developer/get-started.htm
 */

import type { NewsItem } from '$lib/types';
import { logger } from '$lib/config/api';
import { fetchAndRead, type OwnerOptions } from './fetch-helpers';
import { createDataFetcherWithStatus } from './data-fetcher';

export interface NpsAlert {
	id: string;
	title: string;
	description: string;
	parkCode: string;
	category: string; // 'Danger', 'Caution', 'Information', 'Park Closure'
	url: string;
	lastIndexedDate: string | null;
}

export const PARK_NAMES: Record<string, string> = {
	pore: 'Point Reyes',
	muwo: 'Muir Woods',
	goga: 'Golden Gate NRA'
};

/**
 * Fetch active alerts from NPS for Marin-area parks.
 * Returns them as NewsItem[] for the safety or outdoors panel.
 */
export async function fetchNpsAlerts({ signal }: OwnerOptions = {}): Promise<NewsItem[]> {
	try {
		logger.log('NPS', 'Fetching Marin park alerts via local API');
		// The owner and the deadline stay on the request until the body is read.
		const alerts = await fetchAndRead(
			'/api/nps/alerts',
			{ headers: { Accept: 'application/json' }, signal },
			async (response): Promise<NpsAlert[]> => {
				if (!response.ok) throw new Error(`NPS API failed: ${response.status}`);
				return response.json();
			}
		);

		const readAt = Date.now();
		return alerts.map((alert) => ({
			id: `nps-${alert.id}`,
			title: alert.title,
			link: alert.url || `https://www.nps.gov/${alert.parkCode}/planyourvisit/conditions.htm`,
			// NaN when the park gives no date we can read: undated, not new.
			timestamp: Date.parse(alert.lastIndexedDate ?? ''),
			description: alert.description?.slice(0, 300),
			source: `NPS – ${PARK_NAMES[alert.parkCode] || alert.parkCode.toUpperCase()}`,
			category: 'outdoors',
			verification: 'official' as const,
			isAlert: alert.category === 'Danger' || alert.category === 'Park Closure',
			alertLive: { seenAt: readAt, periods: [] }
		}));
	} catch (error) {
		logger.warn('NPS', `Alerts fetch failed: ${(error as Error).message}`);
		return [];
	}
}

/** v2's parks read: the raw alerts, with a failed read reported as one (never "no alerts"). */
export const fetchNpsAlertsWithStatus = createDataFetcherWithStatus<NpsAlert[]>(
	'/api/nps/alerts',
	'NPS',
	[]
);
