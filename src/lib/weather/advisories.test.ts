import { describe, expect, it } from 'vitest';
import {
	MARIN_ALERT_ZONES,
	advisoryRow,
	advisoryScope,
	advisoryWhen,
	currentAdvisories,
	parseNwsAlerts,
	type Advisory,
	type AdvisoryFeedState
} from './advisories';

const NOW = Date.parse('2026-09-29T15:00:00Z'); // 8:00 AM PDT
const MIN = 60_000;

function feature(over: Record<string, unknown> = {}) {
	return {
		properties: {
			id: 'urn:oid:2.49.0.1.840.0.a1',
			event: 'Coastal Flood Advisory',
			headline: 'Coastal Flood Advisory issued September 29',
			severity: 'Minor',
			status: 'Actual',
			messageType: 'Alert',
			sent: '2026-09-29T07:00:00-07:00',
			effective: '2026-09-29T07:00:00-07:00',
			expires: '2026-09-29T15:00:00-07:00',
			ends: '2026-10-01T17:00:00-07:00',
			references: [],
			geocode: { UGC: ['CAZ006', 'CAZ506'] },
			...over
		}
	};
}
const parse = (...overs: Record<string, unknown>[]) =>
	parseNwsAlerts({ features: overs.map(feature) })!;

describe('zones', () => {
	it('come from the corrected config: Marin forecast zones and the county (never CAZ006)', () => {
		expect([...MARIN_ALERT_ZONES].sort()).toEqual(['CAC041', 'CAZ502', 'CAZ505', 'CAZ506']);
	});
});

describe('parseNwsAlerts (identity, lifecycle, applicability)', () => {
	it('keeps identity, issuance, effective, expiry, end, references and the Marin zones only', () => {
		expect(parse({})).toEqual({
			unreadable: 0,
			advisories: [
				{
					id: 'urn:oid:2.49.0.1.840.0.a1',
					event: 'Coastal Flood Advisory',
					headline: 'Coastal Flood Advisory issued September 29',
					severity: 'Minor',
					messageType: 'Alert',
					sentAt: Date.parse('2026-09-29T14:00:00Z'),
					effectiveAt: Date.parse('2026-09-29T14:00:00Z'),
					onsetAt: null,
					expiresAt: Date.parse('2026-09-29T22:00:00Z'),
					endsAt: Date.parse('2026-10-02T00:00:00Z'),
					references: [],
					zones: ['CAZ506'],
					description: null,
					instruction: null
				}
			]
		});
	});
	it('keeps the NWS description and instruction for the advisory reader (MAPX1); a blank one is null', () => {
		const [a] = parse({
			description: '* WHAT...Minor coastal flooding.\n\n* WHERE...North Bay coast.',
			instruction: '  '
		}).advisories;
		expect(a.description).toBe('* WHAT...Minor coastal flooding.\n\n* WHERE...North Bay coast.');
		expect(a.instruction).toBeNull();
		const [b] = parse({ description: 42, instruction: 'Avoid low-lying roads.' }).advisories;
		expect(b.description).toBeNull();
		expect(b.instruction).toBe('Avoid low-lying roads.');
	});
	it.each([
		['a San Francisco-only alert', { geocode: { UGC: ['CAZ006'] } }],
		['a Test message', { status: 'Test' }],
		['an Exercise', { status: 'Exercise' }]
	])('excludes %s (proven not to apply)', (_label, over) => {
		expect(parse(over)).toEqual({ advisories: [], unreadable: 0 });
	});
	it.each([
		['an unknown message type', { messageType: 'Ack' }],
		['a missing id', { id: '' }],
		['a zone-less sent time', { sent: '2026-09-29T07:00:00' }],
		['a missing expiry', { expires: null }],
		['an expiry before it takes effect', { expires: '2026-09-29T06:00:00-07:00' }],
		['a malformed end', { ends: 'soon' }],
		['a malformed start', { onset: 'soon' }],
		['a missing geocode (applicability unknown)', { geocode: null }],
		['a non-string status', { status: 7 }],
		['invalid UGC codes (Codex r2 #5)', { geocode: { UGC: ['garbage'] } }],
		['an empty UGC list', { geocode: { UGC: [] } }],
		['mixed valid and invalid UGC codes', { geocode: { UGC: ['CAZ506', 'bad'] } }],
		['a non-Marin list with a malformed code', { geocode: { UGC: ['CAZ006', 'caz506'] } }],
		[
			'a malformed cancellation reference',
			{ messageType: 'Cancel', references: [{ identifier: 42 }] }
		],
		[
			'a reference without an identifier',
			{ messageType: 'Update', references: [{ sender: 'w-nws.webmaster@noaa.gov' }] }
		],
		['references that are not an array', { references: 'urn:x' }]
	])('counts %s as unreadable, never as "no alerts" (Codex r1 #5)', (_label, over) => {
		expect(parse(over)).toEqual({ advisories: [], unreadable: 1 });
	});
	it('a well-formed non-Marin list is excluded; a Cancel with well-formed references is read', () => {
		expect(parse({ geocode: { UGC: ['CAZ006', 'CAC075'] } })).toEqual({
			advisories: [],
			unreadable: 0
		});
		const cancel = parse({
			id: 'urn:c',
			messageType: 'Cancel',
			references: [{ identifier: 'urn:oid:2.49.0.1.840.0.a1', sender: 'x', sent: 'y' }]
		});
		expect(cancel).toMatchObject({
			unreadable: 0,
			advisories: [{ id: 'urn:c', references: ['urn:oid:2.49.0.1.840.0.a1'] }]
		});
	});
	it('keeps the valid alerts next to an unreadable one', () => {
		const result = parse({}, { id: 'urn:bad', expires: null });
		expect(result.advisories.map((a) => a.id)).toEqual(['urn:oid:2.49.0.1.840.0.a1']);
		expect(result.unreadable).toBe(1);
	});
	it('a body that is not an alert collection is a contract failure (null)', () => {
		for (const body of [null, 'x', {}, { features: 'x' }]) expect(parseNwsAlerts(body)).toBeNull();
		expect(parseNwsAlerts({ features: [] })).toEqual({ advisories: [], unreadable: 0 });
	});
	it('an unknown severity (including a prototype name) reads Unknown; a null end is allowed', () => {
		expect(parse({ severity: 'Bad', ends: null }).advisories[0]).toMatchObject({
			severity: 'Unknown',
			endsAt: null
		});
		expect(parse({ severity: 'toString' }).advisories[0].severity).toBe('Unknown');
	});

	it('a replacement that cannot be shown still retires what it replaces (Codex PR 8 #1)', () => {
		const old = {};
		// An Update that moves the hazard out of Marin: excluded itself, but the old Marin alert is superseded.
		const outOfMarin = {
			id: 'urn:u',
			messageType: 'Update',
			geocode: { UGC: ['CAZ006'] },
			references: [{ identifier: 'urn:oid:2.49.0.1.840.0.a1' }]
		};
		expect(parse(old, outOfMarin)).toEqual({ advisories: [], unreadable: 0 });
		// A Cancel with a valid reference but no expiry: unreadable itself, and still retires its predecessor.
		const cancel = {
			id: 'urn:c',
			messageType: 'Cancel',
			expires: null,
			references: [{ identifier: 'urn:oid:2.49.0.1.840.0.a1' }]
		};
		expect(parse(old, cancel)).toEqual({ advisories: [], unreadable: 1 });
		// A Test message never retires a real alert.
		const test = {
			id: 'urn:t',
			status: 'Test',
			messageType: 'Cancel',
			references: [{ identifier: 'urn:oid:2.49.0.1.840.0.a1' }]
		};
		expect(parse(old, test).advisories.map((a) => a.id)).toEqual(['urn:oid:2.49.0.1.840.0.a1']);
	});
});

describe('currentAdvisories (updates, cancellation, clock)', () => {
	const [base] = parse({}).advisories;
	const at = (over: Partial<Advisory>): Advisory => ({ ...base, ...over });

	it('an Update supersedes the message it references', () => {
		const update = at({ id: 'u1', messageType: 'Update', references: [base.id] });
		expect(currentAdvisories([base, update], NOW).map((a) => a.id)).toEqual(['u1']);
	});
	it('a Cancel removes itself and what it cancels', () => {
		const cancel = at({ id: 'c1', messageType: 'Cancel', references: [base.id] });
		expect(currentAdvisories([base, cancel], NOW)).toEqual([]);
	});
	it('expiry is by the clock: current before, gone at and after expires', () => {
		const a = at({ expiresAt: NOW + MIN });
		expect(currentAdvisories([a], NOW)).toHaveLength(1);
		expect(currentAdvisories([a], NOW + MIN)).toEqual([]);
	});
	it('not yet effective (beyond 5 min of skew) is not shown', () => {
		expect(currentAdvisories([at({ effectiveAt: NOW + 4 * MIN })], NOW)).toHaveLength(1);
		expect(currentAdvisories([at({ effectiveAt: NOW + 6 * MIN })], NOW)).toEqual([]);
	});
	it('most severe first, then newest', () => {
		const minor = at({ id: 'm', severity: 'Minor', sentAt: NOW - MIN });
		const severe = at({ id: 's', severity: 'Severe', sentAt: NOW - 60 * MIN });
		const minorNewer = at({ id: 'n', severity: 'Minor', sentAt: NOW });
		expect(currentAdvisories([minor, severe, minorNewer], NOW).map((a) => a.id)).toEqual([
			's',
			'n',
			'm'
		]);
	});
});

describe('advisoryScope', () => {
	it('county-wide when the county zone or every Marin forecast zone is named', () => {
		expect(advisoryScope({ event: 'Wind Advisory', zones: ['CAC041'] })).toBe('County-wide');
		expect(advisoryScope({ event: 'Wind Advisory', zones: ['CAZ502', 'CAZ505', 'CAZ506'] })).toBe(
			'County-wide'
		);
	});
	it('otherwise names the Marin zones it covers', () => {
		expect(advisoryScope({ event: 'Wind Advisory', zones: ['CAZ506'] })).toBe(
			'North Bay interior valleys'
		);
		expect(advisoryScope({ event: 'Wind Advisory', zones: ['CAZ502', 'CAZ505'] })).toBe(
			'Marin Coastal Range · North Bay coast'
		);
	});
});

describe('advisoryRow (coverage stays visible; no "all clear")', () => {
	const [a] = parse({}).advisories;
	const feed = (over: Partial<AdvisoryFeedState>): AdvisoryFeedState => ({
		advisories: [],
		unreadable: 0,
		lastAttemptAt: NOW - MIN,
		lastSuccessAt: NOW - MIN,
		lastError: null,
		...over
	});
	it('hidden before the first attempt, and when coverage is good and nothing is current', () => {
		expect(advisoryRow(feed({ lastAttemptAt: null, lastSuccessAt: null }), NOW)).toEqual({
			kind: 'hidden'
		});
		expect(advisoryRow(feed({}), NOW)).toEqual({ kind: 'hidden' });
	});
	it('current alerts show; with good coverage there is no staleness notice', () => {
		expect(advisoryRow(feed({ advisories: [a] }), NOW)).toEqual({
			kind: 'alerts',
			advisories: [a],
			notUpdatedSince: null,
			unreadable: 0
		});
	});
	it('an unreadable Marin alert degrades coverage visibly, next to the readable ones', () => {
		expect(advisoryRow(feed({ advisories: [a], unreadable: 1 }), NOW)).toEqual({
			kind: 'alerts',
			advisories: [a],
			notUpdatedSince: null,
			unreadable: 1
		});
		expect(advisoryRow(feed({ unreadable: 2 }), NOW)).toEqual({
			kind: 'unavailable',
			lastSuccessAt: NOW - MIN,
			unreadable: 2
		});
	});
	it('a failed refresh keeps current alerts and says since when', () => {
		expect(
			advisoryRow(
				feed({ advisories: [a], lastError: 'HTTP 503', lastSuccessAt: NOW - 20 * MIN }),
				NOW
			)
		).toEqual({
			kind: 'alerts',
			advisories: [a],
			notUpdatedSince: NOW - 20 * MIN,
			unreadable: 0
		});
	});
	it('coverage older than 15 minutes counts as failed even without an error', () => {
		expect(advisoryRow(feed({ lastSuccessAt: NOW - 16 * MIN }), NOW)).toEqual({
			kind: 'unavailable',
			lastSuccessAt: NOW - 16 * MIN,
			unreadable: 0
		});
	});
	it('a failure with nothing current is "unavailable", never hidden', () => {
		expect(advisoryRow(feed({ lastError: 'HTTP 503', lastSuccessAt: null }), NOW)).toEqual({
			kind: 'unavailable',
			lastSuccessAt: null,
			unreadable: 0
		});
		const expired = { ...a, expiresAt: NOW - MIN };
		expect(advisoryRow(feed({ advisories: [expired], lastError: 'x' }), NOW).kind).toBe(
			'unavailable'
		);
	});
});

/** NWS San Francisco, issued 2026-12-22 4:35 and 8:40 AM PST. */
describe('staged alerts (C-88): what is in force, what is coming, and which shore', () => {
	const MORNING = Date.parse('2026-12-22T11:00:00-08:00');
	const NOON_WED = Date.parse('2026-12-23T12:00:00-08:00');
	const issued = { sent: '2026-12-22T04:35:00-08:00', effective: '2026-12-22T04:35:00-08:00' };
	const bay = { geocode: { UGC: ['CAZ506', 'CAZ508'] } };
	const list = parse(
		{
			...issued,
			...bay,
			id: 'warning',
			event: 'Coastal Flood Warning',
			severity: 'Severe',
			onset: '2026-12-23T12:00:00-08:00',
			expires: '2026-12-23T21:00:00-08:00',
			ends: '2026-12-26T15:00:00-08:00'
		},
		{
			...issued,
			id: 'coast',
			onset: '2026-12-22T04:35:00-08:00',
			expires: '2026-12-23T21:00:00-08:00',
			ends: '2026-12-26T15:00:00-08:00',
			geocode: { UGC: ['CAZ505', 'CAZ509'] }
		},
		{
			...issued,
			...bay,
			id: 'bay',
			onset: '2026-12-22T04:35:00-08:00',
			expires: '2026-12-23T21:00:00-08:00',
			ends: '2026-12-23T12:00:00-08:00'
		}
	).advisories;
	const lines = (now: number) =>
		currentAdvisories(list, now).map(
			(a) => `${a.event} · ${advisoryScope(a)} · ${advisoryWhen(a, now)}`
		);

	it('an upcoming warning says when it starts, beside the two advisories in force', () => {
		expect(lines(MORNING)).toEqual([
			'Coastal Flood Warning · Bay shoreline · starts Dec 23, 12:00 PM · until Dec 26, 3:00 PM',
			'Coastal Flood Advisory · Bay shoreline · until Dec 23, 12:00 PM',
			'Coastal Flood Advisory · North Bay coast · until Dec 26, 3:00 PM'
		]);
	});

	it('at noon the warning takes over and the bay advisory, now ended, leaves', () => {
		expect(lines(NOON_WED - 1)).toHaveLength(3);
		expect(lines(NOON_WED)).toEqual([
			'Coastal Flood Warning · Bay shoreline · until Dec 26, 3:00 PM',
			'Coastal Flood Advisory · North Bay coast · until Dec 26, 3:00 PM'
		]);
	});

	it("tonight's cold comes before tomorrow's, though both were sent together", () => {
		const cold = (id: string, onset: string, ends: string) => ({
			...issued,
			id,
			event: 'Cold Weather Advisory',
			severity: 'Moderate',
			onset,
			ends,
			expires: '2026-12-22T21:00:00-08:00'
		});
		const both = parse(
			cold('b', '2026-12-22T23:00:00-08:00', '2026-12-23T09:00:00-08:00'),
			cold('a', '2026-12-23T23:00:00-08:00', '2026-12-24T09:00:00-08:00')
		).advisories;
		expect(currentAdvisories(both, MORNING).map((a) => advisoryWhen(a, MORNING))).toEqual([
			'starts 11:00 PM · until Dec 23, 9:00 AM',
			'starts Dec 23, 11:00 PM · until Dec 24, 9:00 AM'
		]);
	});

	it('only a coastal flood is moved to the shoreline: inland weather keeps the valleys', () => {
		expect(advisoryScope({ event: 'Cold Weather Advisory', zones: ['CAZ506'] })).toBe(
			'North Bay interior valleys'
		);
	});
});
