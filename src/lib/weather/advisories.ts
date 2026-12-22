/**
 * The NWS advisory contract behind the v2 advisory row (spec §2.2, §13.1).
 *
 * Zones come from the corrected config (Marin forecast zones CAZ502, CAZ505,
 * CAZ506 and county CAC041; measured 2026-09-29). Only `Actual` messages; a
 * Cancel, and anything another message references, never shows. Expiry is
 * evaluated against the clock. An alert is excluded only when its own fields
 * prove it doesn't apply; any other defect makes it unreadable, and the row
 * says coverage is degraded. Never a silent "no advisories".
 */
import { NWS_ALERT_ZONES } from '$lib/config/map';
import { formatAsOf } from '$lib/dashboard/pacific-time';
import { parseFeedDate } from '$lib/news/feed-date';

export const MARIN_ALERT_ZONES: readonly string[] = NWS_ALERT_ZONES;
/** Three 5-minute refreshes; older coverage is reported, not trusted. */
export const ADVISORY_MAX_AGE_MS = 15 * 60_000;
const SKEW_MS = 5 * 60_000;
const isCountyZone = (zone: string) => zone.startsWith('CAC');
const FORECAST_ZONES = MARIN_ALERT_ZONES.filter((z) => !isCountyZone(z));

const ZONE_LABELS: Record<string, string> = {
	CAZ502: 'Marin Coastal Range',
	CAZ505: 'North Bay coast',
	CAZ506: 'North Bay interior valleys',
	CAC041: 'Marin County'
};

export type AdvisorySeverity = 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';
const SEVERITY_RANK: Record<AdvisorySeverity, number> = {
	Extreme: 0,
	Severe: 1,
	Moderate: 2,
	Minor: 3,
	Unknown: 4
};
const MESSAGE_TYPES = new Set(['Alert', 'Update', 'Cancel']);

export interface Advisory {
	id: string;
	event: string;
	headline: string | null;
	severity: AdvisorySeverity;
	messageType: 'Alert' | 'Update' | 'Cancel';
	sentAt: number;
	/** When the message took effect, which can be a day before the hazard does. */
	effectiveAt: number;
	/** When the hazard is expected to start (NWS `onset`), if stated. */
	onsetAt: number | null;
	/** When this message stops being valid (NWS `expires`). */
	expiresAt: number;
	/** When the hazard is expected to end (NWS `ends`), if stated. */
	endsAt: number | null;
	/** Ids of earlier messages this one updates or cancels. */
	references: string[];
	/** The Marin zones this alert names. */
	zones: string[];
	/** NWS's own text, shown in the advisory reader (MAPX1); null when absent or blank. */
	description: string | null;
	instruction: string | null;
}

export interface ParsedAlerts {
	advisories: Advisory[];
	/** Alerts that may apply to Marin but could not be read. */
	unreadable: number;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const instant = (v: unknown): number | null => (typeof v === 'string' ? parseFeedDate(v) : null);
/** NWS UGC code: state, C (county) or Z (zone), three digits, e.g. CAZ506, CAC041. */
const UGC_CODE = /^[A-Z]{2}[CZ]\d{3}$/;
const isUgcCode = (z: unknown): z is string => typeof z === 'string' && UGC_CODE.test(z);
const EXCLUDED = 'excluded' as const;
const UNREADABLE = 'unreadable' as const;

function classify(feature: unknown): Advisory | typeof EXCLUDED | typeof UNREADABLE {
	if (!isRec(feature) || !isRec(feature.properties)) return UNREADABLE;
	const p = feature.properties;
	// Excluded only on proof from the alert's own fields.
	if (typeof p.status !== 'string') return UNREADABLE;
	if (p.status !== 'Actual') return EXCLUDED;
	const ugc = isRec(p.geocode) ? p.geocode.UGC : undefined;
	// Non-intersection proves irrelevance only for a syntactically valid list (Codex r2 #5).
	if (!Array.isArray(ugc) || ugc.length === 0 || !ugc.every(isUgcCode)) return UNREADABLE;
	const zones = MARIN_ALERT_ZONES.filter((z) => ugc.includes(z));
	if (zones.length === 0) return EXCLUDED;
	// It applies to Marin: from here any defect is unreadable, never dropped.
	if (!MESSAGE_TYPES.has(p.messageType as string)) return UNREADABLE;
	if (typeof p.id !== 'string' || !p.id || typeof p.event !== 'string' || !p.event)
		return UNREADABLE;
	const sentAt = instant(p.sent);
	const effectiveAt = instant(p.effective);
	const expiresAt = instant(p.expires);
	if (sentAt === null || effectiveAt === null || expiresAt === null || expiresAt <= effectiveAt)
		return UNREADABLE;
	const hasEnd = p.ends !== null && p.ends !== undefined;
	const endsAt = hasEnd ? instant(p.ends) : null;
	if (hasEnd && endsAt === null) return UNREADABLE;
	const hasOnset = p.onset !== null && p.onset !== undefined;
	const onsetAt = hasOnset ? instant(p.onset) : null;
	if (hasOnset && onsetAt === null) return UNREADABLE;
	// Malformed lifecycle references could hide an update or cancellation: unreadable, never dropped.
	if (p.references !== undefined && p.references !== null && !Array.isArray(p.references))
		return UNREADABLE;
	const rawRefs: unknown[] = Array.isArray(p.references) ? p.references : [];
	if (
		!rawRefs.every((r) => isRec(r) && typeof r.identifier === 'string' && r.identifier.length > 0)
	)
		return UNREADABLE;
	const references = rawRefs.map((r) => (r as Rec).identifier as string);
	// hasOwn, not `in`: a severity of "toString" must read Unknown, not a prototype member.
	const severity = Object.hasOwn(SEVERITY_RANK, p.severity as string)
		? (p.severity as AdvisorySeverity)
		: 'Unknown';
	return {
		id: p.id,
		event: p.event,
		headline: typeof p.headline === 'string' ? p.headline : null,
		severity,
		messageType: p.messageType as Advisory['messageType'],
		sentAt,
		effectiveAt,
		onsetAt,
		expiresAt,
		endsAt,
		references,
		zones,
		description: text(p.description),
		instruction: text(p.instruction)
	};
}

/** The ids an Actual message updates or cancels, from its well-formed references only. */
function retiredBy(feature: unknown): string[] {
	if (!isRec(feature) || !isRec(feature.properties)) return [];
	const p = feature.properties;
	if (p.status !== 'Actual' || !Array.isArray(p.references)) return [];
	return p.references.flatMap((r) =>
		isRec(r) && typeof r.identifier === 'string' && r.identifier ? [r.identifier] : []
	);
}

export function parseNwsAlerts(json: unknown): ParsedAlerts | null {
	if (!isRec(json) || !Array.isArray(json.features)) return null;
	const advisories: Advisory[] = [];
	const retired = new Set<string>();
	let unreadable = 0;
	for (const feature of json.features) {
		// Lifecycle first: an Actual message retires what it references even when it can't be
		// shown itself (moved out of Marin, or unreadable), so its predecessor never lingers.
		for (const id of retiredBy(feature)) retired.add(id);
		const result = classify(feature);
		if (result === UNREADABLE) unreadable += 1;
		else if (result !== EXCLUDED) advisories.push(result);
	}
	return { advisories: advisories.filter((a) => !retired.has(a.id)), unreadable };
}

const startsAt = (a: Advisory) => a.onsetAt ?? a.effectiveAt;

/** In force or issued for later. Most severe first, then the soonest to start. */
export function currentAdvisories(list: readonly Advisory[], now: number): Advisory[] {
	const superseded = new Set(list.flatMap((a) => a.references));
	return list
		.filter(
			(a) =>
				a.messageType !== 'Cancel' &&
				!superseded.has(a.id) &&
				a.effectiveAt <= now + SKEW_MS &&
				now < a.expiresAt &&
				(a.endsAt === null || now < a.endsAt)
		)
		.sort(
			(a, b) =>
				SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
				Math.max(startsAt(a), now) - Math.max(startsAt(b), now) ||
				b.sentAt - a.sentAt ||
				a.id.localeCompare(b.id)
		);
}

/** "until …", and first "starts …" for a hazard that hasn't begun: issued is not in force. */
export function advisoryWhen(a: Advisory, now: number): string {
	const until = `until ${formatAsOf(a.endsAt ?? a.expiresAt, now)}`;
	return startsAt(a) > now ? `starts ${formatAsOf(startsAt(a), now)} · ${until}` : until;
}

export const zoneNames = (zones: readonly string[]): string[] =>
	zones.map((z) => ZONE_LABELS[z] ?? z);

/** NWS has no bay zone for Marin: the interior zone runs to the bay, and only its shore floods. */
export function advisoryScope({ event, zones }: Pick<Advisory, 'event' | 'zones'>): string {
	if (zones.some(isCountyZone) || FORECAST_ZONES.every((z) => zones.includes(z)))
		return 'County-wide';
	const coastalFlood = event.startsWith('Coastal Flood');
	return zoneNames(zones)
		.map((name, i) => (coastalFlood && zones[i] === 'CAZ506' ? 'Bay shoreline' : name))
		.join(' · ');
}

export interface AdvisoryFeedState {
	advisories: Advisory[];
	/** Unreadable Marin alerts in the last successful read. */
	unreadable: number;
	lastAttemptAt: number | null;
	lastSuccessAt: number | null;
	lastError: string | null;
}

export type AdvisoryRow =
	| { kind: 'hidden' }
	| { kind: 'alerts'; advisories: Advisory[]; notUpdatedSince: number | null; unreadable: number }
	| { kind: 'unavailable'; lastSuccessAt: number | null; unreadable: number };

export function advisoryRow(feed: AdvisoryFeedState, now: number): AdvisoryRow {
	if (feed.lastAttemptAt === null) return { kind: 'hidden' };
	const active = currentAdvisories(feed.advisories, now);
	const fresh =
		feed.lastError === null &&
		feed.lastSuccessAt !== null &&
		now - feed.lastSuccessAt <= ADVISORY_MAX_AGE_MS;
	const { unreadable } = feed;
	if (fresh && unreadable === 0 && active.length === 0) return { kind: 'hidden' };
	if (active.length)
		return {
			kind: 'alerts',
			advisories: active,
			notUpdatedSince: fresh ? null : feed.lastSuccessAt,
			unreadable
		};
	return { kind: 'unavailable', lastSuccessAt: feed.lastSuccessAt, unreadable };
}
