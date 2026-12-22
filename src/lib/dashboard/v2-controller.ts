/**
 * The v2 dashboard's one owner of data (spec §13.7). Created by DashboardV2,
 * aborted when it is destroyed. It loads the brief/map essentials whatever
 * sections are open, reads news from the shared snapshot (never the browser
 * feed/article/geocode chain), owns the news store while mounted, and
 * exposes per-source status whose provenance comes from the values.
 */
import { get, derived, writable, type Readable, type Writable } from 'svelte/store';
import { news } from '$lib/stores/news';
import type { StoreClaim } from '$lib/stores/ownership';
import type { HeadingRead } from './cam-heading';
import { createCamHeadings, fetchCamHeadings, type CamHeadings } from './cam-headings-store';
import { gasPriceStore } from '$lib/stores/gas-prices';
import { evChargingStore } from '$lib/stores/ev-charging';
import { coffeeIndexStore } from '$lib/stores/coffee';
import { fitnessStore } from '$lib/stores/fitness';
import { fetchGasPriceDataWithStatus } from '$lib/api/marin/gas-prices';
import { fetchEvChargingDataWithStatus } from '$lib/api/marin/ev-charging';
import { fetchCoffeeIndexDataWithStatus } from '$lib/api/marin/coffee';
import { fetchFitnessDataWithStatus } from '$lib/api/marin/fitness';
import {
	earthquakesToNewsItems,
	fetchNpsAlerts,
	fetchSupplementalActivityFeeds,
	fetchSupplementalPoliceLogs,
	fetchTransitAlerts,
	readEarthquakesOrThrow,
	readSeeClickFixIssues
} from '$lib/api/marin';
import { boundedOp, DEFAULT_OP_DEADLINE_MS } from '$lib/api/marin/bounded-op';
import { fetchAirportStatusOrThrow } from '$lib/api/marin/airport-status';
import { fetchGgAlertsWithStatus } from '$lib/api/marin/gg-alerts';
import { fetchEmailIntakeWithStatus } from '$lib/api/marin/email-intake';
import { readFireIncidentsOrThrow, type FireRead } from '$lib/api/marin/calfire';
import { readMarineForecastOrThrow, type MarineForecastRead } from '$lib/api/marin/marine';
import { readAirQualityOrThrow, type AirQualityRead } from '$lib/api/marin/airnow';
import { readEarthquakesWeekOrThrow, type EarthquakeRead } from '$lib/api/marin/usgs';
import type { TrailWeather } from '$lib/api/marin/trail-weather';
import type { RareRead, WastewaterRead } from '$lib/api/marin/wastewater';
import { fetchHealthReport, type HealthReportJson } from '$lib/api/marin/health-report';
import { fetchMarinAdvisories } from '$lib/api/marin/nws-advisories';
import { fetchHourlyPopOrThrow } from '$lib/api/marin/nws-hourly';
import {
	fetchLatestObservation,
	fetchObservationHistoryOrThrow
} from '$lib/api/marin/nws-observation';
import { fetchTideEventsOrThrow, fetchTideHourlyOrThrow } from '$lib/api/marin/tides';
import {
	fetchTrafficCorridorsOrThrow,
	type TrafficCorridorsData
} from '$lib/api/marin/traffic-corridors';
import type { TransitAgencyRead } from '$lib/api/marin/transit';
import type { AirportStatusData } from '$lib/types/airport';
import type { GgAlertsBlob } from '$lib/gg-alerts';
import type { EmailIntakeRead } from '$lib/email-intake';
import type { LocationPreset } from '$lib/config/locations';
import type { AdvisoryFeedState, ParsedAlerts } from '$lib/weather/advisories';
import { createAdvisoryFeed } from './advisory-feed';
import { createBriefStore, type BriefFetchers, type BriefState } from './brief-store';
import {
	AIRPORT_MAX_AGE_MS,
	EMAIL_INTAKE_MAX_AGE_MS,
	GG_ALERTS_MAX_AGE_MS,
	TRAFFIC_MAX_AGE_MS,
	type TransitState
} from './getting-around';
import { AIR_MAX_AGE_MS, OUTDOORS_DATASETS, OUTDOORS_MAX_AGE_MS } from './outdoors';
import { COST_DATASETS, costMaxAgeMs, housingObservedAt } from './cost';
import { CIVIC_DATASETS } from './news-civic';
import { EVENTS_DATASETS } from './events';
import { fetchActivityReadWithStatus, type ActivityRead } from '$lib/api/marin/activity';
import { readSheriffBlotterOrThrow, type BlotterRead } from '$lib/api/marin/blotter';
import { fetchPoliceLogsDataWithStatus } from '$lib/api/marin/police-logs';
import { fetchNpsAlertsWithStatus, type NpsAlert } from '$lib/api/marin/nps';
import { fetchCompositeDataWithStatus } from '$lib/api/marin/composite';
import { fetchLifestyleWithStatus } from '$lib/api/marin/lifestyle';
import { fetchCappuccinoDataWithStatus } from '$lib/api/marin/cappuccino';
import { fetchGroceryBasketDataWithStatus } from '$lib/api/marin/grocery-basket';
import { fetchGroceryInflationWithStatus } from '$lib/api/marin/grocery-inflation';
import type { GroceryInflation } from '$lib/grocery/inflation';
import { fetchWineIndexDataWithStatus } from '$lib/api/marin/wine-index';
import { fetchSchoolTuitionDataWithStatus } from '$lib/api/marin/school-tuition';
import { fetchHousingDataWithStatus, type HousingMetric } from '$lib/api/marin/housing';
import type { FetchResult } from '$lib/api/marin/data-fetcher';
import type { CompositeData } from '$lib/types/composite';
import type { LifestyleCard } from '$lib/lifestyle/view';
import type { CoffeeData, CoffeeIndexData } from '$lib/types/coffee';
import type { EvChargingData } from '$lib/types/ev-charging';
import type { FitnessData } from '$lib/types/fitness';
import type { GasPriceData } from '$lib/types/gas';
import type { GroceryBasketData } from '$lib/types/grocery';
import type { WineIndexData } from '$lib/types/wine';
import type { SchoolIndexData } from '$lib/types/school';
import {
	createTvNewsLoader,
	TV_NEWS_SOURCES,
	type PartOutcome,
	type TvNewsPart,
	type TvNewsSources
} from '$lib/components/tv/tv-news';
import type { NewsSnapshotView } from '$lib/news/snapshot';
import type { NewsItem } from '$lib/types';
import { createDatasetRegistry, dataset, type DatasetDef } from './datasets';
import { DATASET_POLICY } from './dataset-policy';
import {
	PART_NAMES,
	datasetEntry,
	fromLoaderPart,
	fromSnapshotRead,
	fromSnapshotSource,
	seededSnapshotOutcome,
	type DatasetFetch
} from './source-adapters';
import type { SourceStatusEntry } from './source-status';

export const V2_REFRESH_MS = 5 * 60_000;
/**
 * How often a page asks whether a cycle is due. A machine waking from sleep fires no
 * visibilitychange (the page stayed visible) and a paused 5-minute timer picks up where it left
 * off, so a plain interval would leave reads "out of date" for minutes while the sources are fine.
 */
export const V2_WAKE_CHECK_MS = 30_000;
export const V2_MIN_REFRESH_GAP_MS = 60_000;
const DAY_MS = 86_400_000;

export { DATASET_POLICY };
type PolicyId = keyof typeof DATASET_POLICY;
const maxAge = (id: PolicyId) => DATASET_POLICY[id].maxAgeDays * DAY_MS;
/** Provenance travels with the value: the payload's own scrape time. */
const scrapedAt = (d: { current: { lastSuccessfulScrapeAt?: string | null } | null }) =>
	d.current?.lastSuccessfulScrapeAt;

/** The map's own copies of the place datasets (MAPX2b): it never reads the shared stores. */
export interface PlaceStores {
	gas: Writable<GasPriceData | null>;
	ev: Writable<EvChargingData | null>;
	coffee: Writable<CoffeeIndexData | null>;
	fitness: Writable<FitnessData | null>;
}

/** Brief/map essentials. Gas, EV, coffee and fitness also fill the shared stores Cost reads. */
function essentialDatasets(places: PlaceStores): DatasetDef[] {
	return [
		dataset({
			id: 'gas',
			name: 'Gas prices',
			tier: 'essential',
			load: (signal) => fetchGasPriceDataWithStatus({ signal }),
			commit: (d) => {
				gasPriceStore.set(d);
				places.gas.set(d);
			},
			observedAtOf: scrapedAt,
			maxAgeMs: maxAge('gas')
		}),
		dataset({
			id: 'ev',
			name: 'EV charging',
			tier: 'essential',
			load: (signal) => fetchEvChargingDataWithStatus({ signal }),
			commit: (d) => {
				evChargingStore.set(d);
				places.ev.set(d);
			},
			observedAtOf: scrapedAt,
			maxAgeMs: maxAge('ev')
		}),
		dataset({
			id: 'coffee',
			name: 'Coffee index',
			tier: 'essential',
			load: (signal) => fetchCoffeeIndexDataWithStatus({ signal }),
			commit: (d) => {
				coffeeIndexStore.set(d);
				places.coffee.set(d);
			},
			observedAtOf: scrapedAt,
			maxAgeMs: maxAge('coffee')
		}),
		dataset({
			id: 'fitness',
			name: 'Fitness drop-ins',
			tier: 'essential',
			load: (signal) => fetchFitnessDataWithStatus({ signal }),
			commit: (d) => {
				fitnessStore.set(d);
				places.fitness.set(d);
			},
			observedAtOf: scrapedAt,
			maxAgeMs: maxAge('fitness')
		})
	];
}

/** Getting Around's details (§13.7): loaded through ensure() when the section opens, then each cycle. */
function detailDatasets(
	airport: Writable<AirportStatusData | null>,
	traffic: Writable<TrafficCorridorsData | null>
): DatasetDef[] {
	return [
		dataset<AirportStatusData>({
			id: 'airport',
			name: 'FAA airport status',
			tier: 'detail',
			load: async (signal) => ({
				ok: true,
				data: await fetchAirportStatusOrThrow({ signal }),
				dataSource: 'live'
			}),
			commit: (d) => airport.set(d),
			observedAtOf: (d) => d.lastUpdated,
			maxAgeMs: AIRPORT_MAX_AGE_MS
		}),
		dataset<TrafficCorridorsData>({
			id: 'traffic',
			name: '511 traffic',
			tier: 'detail',
			load: async (signal) => ({
				ok: true,
				data: await fetchTrafficCorridorsOrThrow({ signal }),
				dataSource: 'live'
			}),
			commit: (d) => traffic.set(d),
			observedAtOf: (d) => d.checkedAt,
			maxAgeMs: TRAFFIC_MAX_AGE_MS
		})
	];
}

const isoOrNull = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

/** Outdoors' detail reads (desktop Goal 2): loaded through ensure() when the section opens. */
function outdoorsDatasets(stores: OutdoorsStores): DatasetDef[] {
	const D = OUTDOORS_DATASETS;
	return [
		dataset<MarineForecastRead>({
			...D.marine,
			tier: 'detail',
			load: async (signal) => ({
				ok: true,
				data: await readMarineForecastOrThrow({ signal }),
				dataSource: 'live'
			}),
			commit: (d) => stores.marine.set(d),
			observedAtOf: (d) => isoOrNull(d.checkedAt),
			maxAgeMs: OUTDOORS_MAX_AGE_MS
		}),
		dataset<FireRead>({
			...D.fires,
			tier: 'detail',
			load: async (signal) => ({
				ok: true,
				data: await readFireIncidentsOrThrow({ signal }),
				dataSource: 'live'
			}),
			commit: (d) => stores.fires.set(d),
			observedAtOf: (d) => isoOrNull(d.checkedAt),
			maxAgeMs: OUTDOORS_MAX_AGE_MS
		}),
		dataset<EarthquakeRead>({
			...D.quakes,
			tier: 'detail',
			load: async (signal) => ({
				ok: true,
				data: await readEarthquakesWeekOrThrow({ signal }),
				dataSource: 'live'
			}),
			commit: (d) => stores.quakesWeek.set(d),
			observedAtOf: (d) => isoOrNull(d.observedAt),
			maxAgeMs: OUTDOORS_MAX_AGE_MS
		}),
		dataset<AirQualityRead>({
			...D.air,
			tier: 'detail',
			load: async (signal) => ({
				ok: true,
				data: await readAirQualityOrThrow({ signal }),
				dataSource: 'live'
			}),
			commit: (d) => stores.airQuality.set(d),
			// The observation's own hour; with no reading, only our check has a time.
			observedAtOf: (d) => isoOrNull(d.reading ? d.reading.observedAt : d.checkedAt),
			maxAgeMs: AIR_MAX_AGE_MS
		}),
		dataset<TrailWeather>({
			...D.trails,
			tier: 'detail',
			load: async (signal) => ({
				ok: true,
				data: await (
					await import('$lib/api/marin/trail-weather')
				).readTrailWeatherOrThrow({ signal }),
				dataSource: 'live'
			}),
			commit: (d) => stores.trails.set(d),
			observedAtOf: (d) => isoOrNull(d.checkedAt),
			maxAgeMs: OUTDOORS_MAX_AGE_MS
		}),
		dataset<WastewaterRead>({
			...D.wastewater,
			tier: 'detail',
			load: async (signal) => ({
				ok: true,
				// Loaded with its card, not with the page: the home page's first JS has a budget.
				data: await (await import('$lib/api/marin/wastewater')).readWastewaterOrThrow({ signal }),
				dataSource: 'live'
			}),
			commit: (d) => stores.wastewater.set(d),
			// When we asked. Each level carries its own week, and the card ages it from that.
			observedAtOf: (d) => isoOrNull(d.checkedAt),
			maxAgeMs: OUTDOORS_MAX_AGE_MS
		}),
		dataset<RareRead>({
			...D.rareTests,
			tier: 'detail',
			load: async (signal) => {
				const cdc = await import('$lib/api/marin/wastewater');
				const read = await cdc.readRareTestsOrThrow({ signal });
				const tests = cdc.keepLastSamples(read.tests, get(stores.rareTests)?.tests);
				return { ok: true, data: { ...read, tests }, dataSource: 'live' };
			},
			commit: (d) => stores.rareTests.set(d),
			observedAtOf: (d) => isoOrNull(d.checkedAt),
			maxAgeMs: OUTDOORS_MAX_AGE_MS
		})
	];
}

/** Cost & Character's own reads (gas, coffee and fitness are already essentials). */
export interface CostReads {
	composite: CompositeData | null;
	cappuccino: CoffeeData | null;
	grocery: GroceryBasketData | null;
	groceryInflation: GroceryInflation | null;
	wine: WineIndexData | null;
	school: SchoolIndexData | null;
	housing: HousingMetric[] | null;
	lifestyle: LifestyleCard | null;
}

/** Cost's detail reads (desktop Goal 3): loaded through ensure() when the section opens. */
function costDatasets(store: Writable<CostReads>): DatasetDef[] {
	const def = <K extends keyof CostReads>(
		key: K,
		load: (signal: AbortSignal) => Promise<FetchResult<NonNullable<CostReads[K]>>>,
		observedAtOf: (d: NonNullable<CostReads[K]>) => unknown
	) =>
		dataset<NonNullable<CostReads[K]>>({
			id: COST_DATASETS[key].id,
			name: COST_DATASETS[key].name,
			tier: 'detail',
			load,
			commit: (d) => store.update((all) => ({ ...all, [key]: d })),
			observedAtOf,
			maxAgeMs: costMaxAgeMs(key)
		});
	return [
		def('composite', (signal) => fetchCompositeDataWithStatus({ signal }), scrapedAt),
		def('cappuccino', (signal) => fetchCappuccinoDataWithStatus({ signal }), scrapedAt),
		def('grocery', (signal) => fetchGroceryBasketDataWithStatus({ signal }), scrapedAt),
		// BLS's own month ages it, as health does: our read never refreshes an old period.
		def(
			'groceryInflation',
			(signal) => fetchGroceryInflationWithStatus({ signal }),
			(d) =>
				d.status === 'ok'
					? new Date(
							Date.UTC(Number(d.latest.period.slice(0, 4)), Number(d.latest.period.slice(5, 7)), 0)
						).toISOString()
					: null
		),
		def('wine', (signal) => fetchWineIndexDataWithStatus({ signal }), scrapedAt),
		def('school', (signal) => fetchSchoolTuitionDataWithStatus({ signal }), scrapedAt),
		// Redfin's months carry no read time: the end of the newest month dates it, as health does.
		def('housing', () => fetchHousingDataWithStatus(), housingObservedAt),
		// Its observation is the last run that priced every household on in-date reads.
		def(
			'lifestyle',
			(signal) => fetchLifestyleWithStatus({ signal }),
			(d) => d.lastSuccessfulScrapeAt
		)
	];
}

/** News & Civic's police and parks reads and Events' calendar (desktop Goal 4). */
export interface CivicReads {
	police: NewsItem[] | null;
	nps: NpsAlert[] | null;
	activity: NewsItem[] | null;
}

/**
 * Loaded through ensure() when News & Civic or Events opens, or the map's Shows layer is on.
 * Police and parks payloads carry no time of their own; activity's is the cron's sync time.
 */
function civicDatasets(store: Writable<CivicReads>): DatasetDef[] {
	const def = <K extends keyof CivicReads>(
		key: K,
		meta: { id: string; name: string },
		load: (signal: AbortSignal) => Promise<FetchResult<NonNullable<CivicReads[K]>>>
	) =>
		dataset<NonNullable<CivicReads[K]>>({
			...meta,
			tier: 'detail',
			load,
			commit: (d) => store.update((all) => ({ ...all, [key]: d })),
			observedAtOf: () => null,
			maxAgeMs: null
		});
	return [
		def('police', CIVIC_DATASETS.police, (signal) => fetchPoliceLogsDataWithStatus({ signal })),
		def('nps', CIVIC_DATASETS.nps, (signal) => fetchNpsAlertsWithStatus({ signal })),
		dataset<ActivityRead>({
			...EVENTS_DATASETS.activity,
			tier: 'detail',
			load: (signal) => fetchActivityReadWithStatus({ signal }),
			commit: (d) => store.update((all) => ({ ...all, activity: d.items })),
			observedAtOf: (d) => d.syncedAt,
			maxAgeMs: null
		})
	];
}

interface OutdoorsStores {
	marine: Writable<MarineForecastRead | null>;
	fires: Writable<FireRead | null>;
	quakesWeek: Writable<EarthquakeRead | null>;
	airQuality: Writable<AirQualityRead | null>;
	trails: Writable<TrailWeather | null>;
	wastewater: Writable<WastewaterRead | null>;
	rareTests: Writable<RareRead | null>;
}

export const BRIEF_FETCHERS: BriefFetchers = {
	hourly: (lat, lon, signal) => fetchHourlyPopOrThrow(lat, lon, { signal }),
	observation: (station, signal) => fetchLatestObservation(station, { signal }),
	tides: (stationId, signal) => fetchTideEventsOrThrow(stationId, { signal }),
	history: (station, signal) => fetchObservationHistoryOrThrow(station, { signal }),
	tideHourly: (stationId, signal) => fetchTideHourlyOrThrow(stationId, { signal })
};

/**
 * TV slice 3's sources, each owned by v2 (Codex PR 6 #1): every adapter request
 * gets its own signal, aborted by the owner's disposal or by a deadline that
 * covers the body, so no request outlives the page or its part deadline.
 */
export function v2NewsSources(
	signal: AbortSignal,
	{
		deadlineMs = DEFAULT_OP_DEADLINE_MS,
		onTransit,
		onBlotter,
		now = Date.now
	}: {
		deadlineMs?: number;
		/** The owner's clock: a read is timed by it. */
		now?: () => number;
		onTransit?: (reads: readonly TransitAgencyRead[]) => void;
		/** The blotter's whole read (its hidden count and cap), published as transit's is. */
		onBlotter?: (read: BlotterRead) => void;
	} = {}
): TvNewsSources {
	const owned =
		<T>(part: string, run: (s: AbortSignal) => Promise<T>) =>
		() =>
			boundedOp(`news ${part}`, run, { owner: signal, timeoutMs: deadlineMs });
	return {
		...TV_NEWS_SOURCES,
		nps: owned('nps', (s) => fetchNpsAlerts({ signal: s })),
		earthquakes: owned('earthquakes', async (s) => {
			const { quakes, observedAt } = await readEarthquakesOrThrow({ signal: s, liveOnly: true });
			return { items: earthquakesToNewsItems(quakes), observedAt };
		}),
		transit: owned('transit', async (s) => {
			const read = await fetchTransitAlerts({ signal: s });
			// A read cut short by its deadline or the owner didn't check every agency: not published.
			if (!s.aborted) onTransit?.(read.agencies);
			return read.items;
		}),
		'sheriff-blotter': owned('sheriff-blotter', async (s) => {
			const read = await readSheriffBlotterOrThrow({ signal: s, now });
			if (!s.aborted) onBlotter?.(read);
			return { items: read.reports, observedAt: read.observedAt };
		}),
		'police-logs': owned('police-logs', (s) => fetchSupplementalPoliceLogs({ signal: s })),
		'supplemental-activity': owned('supplemental-activity', (s) =>
			fetchSupplementalActivityFeeds({ signal: s })
		),
		seeclickfix: owned('seeclickfix', (s) => readSeeClickFixIssues({ signal: s }))
	};
}

type AdapterPart = Exclude<TvNewsPart, 'snapshot'>;
const ADAPTER_PARTS = (Object.keys(PART_NAMES) as TvNewsPart[]).filter(
	(p): p is AdapterPart => p !== 'snapshot'
);

interface PartRecord {
	outcome: PartOutcome;
	hadSuccess: boolean;
	/** The last successful read's payload time; a failure leaves it as it was. */
	observedAt: number | null;
}

export interface ControllerDeps {
	signal: AbortSignal;
	now?: () => number;
	newsSources?: TvNewsSources;
	datasets?: readonly DatasetDef[];
	/** Whole-operation deadline for each dataset read (default 15 s). */
	deadlineMs?: number;
	briefFetchers?: BriefFetchers;
	fetchAdvisories?: (signal: AbortSignal) => Promise<ParsedAlerts>;
	/** The server-rendered snapshot (DASH-FLIP1): the starting view, held to the loader's order. */
	initialSnapshot?: NewsSnapshotView | null;
	/** The server's advisory read (MOBILE1): the row as the first paint showed it. */
	initialAdvisories?: AdvisoryFeedState | null;
	/** The cameras' heading read (MAPX4; default `/api/cams/heading`). */
	loadCamHeadings?: (signal: AbortSignal) => Promise<HeadingRead>;
}

export interface DashboardV2Controller {
	start(): Promise<void>;
	refresh(options?: { force?: boolean }): Promise<void>;
	/** A cycle only once V2_REFRESH_MS has passed since the last: call it often. */
	refreshIfDue(): Promise<void>;
	ensure(id: string): Promise<void>;
	earthquakes: Readable<NewsItem[]>;
	sources: Readable<SourceStatusEntry[]>;
	/** A refresh cycle is in flight; a refresh asked for meanwhile joins it rather than starting one. */
	cycling: Readable<boolean>;
	/** The applied news snapshot view (Latest reporting and the map read it; D1 PR 9). */
	snapshot: Readable<NewsSnapshotView | null>;
	/** This controller's own Fix It (311) items; null until its first successful commit. */
	fixIt: Readable<NewsItem[] | null>;
	/** This controller's last successful blotter read (NEWSPIN1); a failure leaves it as it was. */
	blotter: Readable<BlotterRead | null>;
	brief: Readable<BriefState>;
	/** The desktop brief's trace and tide curve (MAPX1); the phone never asks. */
	enableBriefDetail(): Promise<void>;
	disableBriefDetail(): void;
	/** Outdoors opened: chart 4 reads the station, on any screen. */
	enableBriefStation(): Promise<void>;
	advisories: Readable<AdvisoryFeedState>;
	setLocation(preset: LocationPreset): void;
	healthReport: Readable<HealthReportJson | null>;
	datasetOutcomes: Readable<Readonly<Record<string, DatasetFetch>>>;
	/** Each dataset's reader name, by id (the source-health dialog names a failing read). */
	datasetNames: Readonly<Record<string, string>>;
	/** Each transit agency's last complete read (null until the first) and the latest read's error. */
	transit: Readable<TransitState>;
	/** goldengate.org's alert list (GGALERT1): read with transit, whatever sections are open. */
	ggAlerts: Readable<GgAlertsBlob | null>;
	/** Golden Gate's alert emails (email intake v1): read with transit, like goldengate.org's list. */
	emailIntake: Readable<EmailIntakeRead | null>;
	/** Getting Around's details, loaded through ensure('airport' | 'traffic'). */
	airport: Readable<AirportStatusData | null>;
	traffic: Readable<TrafficCorridorsData | null>;
	/** The map's gas, EV, coffee and fitness, committed by the essentials (MAPX2b, MAPX2c). */
	places: {
		[K in keyof PlaceStores]: Readable<PlaceStores[K] extends Writable<infer T> ? T : never>;
	};
	/** Outdoors' details, loaded through ensure(OUTDOORS_DATASETS.*.id). */
	marine: Readable<MarineForecastRead | null>;
	fires: Readable<FireRead | null>;
	quakesWeek: Readable<EarthquakeRead | null>;
	airQuality: Readable<AirQualityRead | null>;
	trails: Readable<TrailWeather | null>;
	wastewater: Readable<WastewaterRead | null>;
	rareTests: Readable<RareRead | null>;
	/** Cost & Character's own reads, loaded through ensure(COST_DATASETS.*.id). */
	cost: Readable<CostReads>;
	/** News & Civic's and Events' own reads, loaded through ensure(CIVIC_DATASETS / EVENTS_DATASETS). */
	civic: Readable<CivicReads>;
	/** The cameras' last reported headings, read only while held (MAPX4). */
	camHeadings: CamHeadings;
}

export function createDashboardV2Controller(deps: ControllerDeps): DashboardV2Controller {
	const now = deps.now ?? Date.now;
	const healthReport = writable<HealthReportJson | null>(null);
	const airport = writable<AirportStatusData | null>(null);
	const traffic = writable<TrafficCorridorsData | null>(null);
	const places: PlaceStores = {
		gas: writable(null),
		ev: writable(null),
		coffee: writable(null),
		fitness: writable(null)
	};
	const transit = writable<TransitState>({ reads: null, error: null });
	const ggAlerts = writable<GgAlertsBlob | null>(null);
	const emailIntake = writable<EmailIntakeRead | null>(null);
	const outdoors: OutdoorsStores = {
		marine: writable(null),
		fires: writable(null),
		quakesWeek: writable(null),
		airQuality: writable(null),
		trails: writable(null),
		wastewater: writable(null),
		rareTests: writable(null)
	};
	const cost = writable<CostReads>({
		composite: null,
		cappuccino: null,
		grocery: null,
		groceryInflation: null,
		wine: null,
		school: null,
		housing: null,
		lifestyle: null
	});
	const civic = writable<CivicReads>({ police: null, nps: null, activity: null });
	// /api/health feeds the header indicator only; it never re-dates a dataset (Codex r1 #3).
	const defs = deps.datasets ?? [
		...essentialDatasets(places),
		dataset({
			id: 'health',
			name: 'Source health',
			tier: 'essential',
			load: (signal) => fetchHealthReport({ signal }),
			commit: (d) => healthReport.set(d),
			observedAtOf: () => null,
			maxAgeMs: null
		}),
		// Transit's header reads it closed or open (Decision 9), so it loads with the essentials.
		dataset<GgAlertsBlob | null>({
			id: 'gg-alerts',
			name: 'goldengate.org alerts',
			tier: 'essential',
			load: (signal) => fetchGgAlertsWithStatus({ signal }),
			commit: (d) => ggAlerts.set(d),
			observedAtOf: (d) => d?.lastSuccessfulScrapeAt,
			maxAgeMs: GG_ALERTS_MAX_AGE_MS
		}),
		dataset<EmailIntakeRead | null>({
			id: 'email-intake',
			name: 'Golden Gate alert emails',
			tier: 'essential',
			load: (signal) => fetchEmailIntakeWithStatus({ signal }),
			commit: (d) => emailIntake.set(d),
			observedAtOf: (d) => d?.checkedAt,
			maxAgeMs: EMAIL_INTAKE_MAX_AGE_MS
		}),
		...detailDatasets(airport, traffic),
		...outdoorsDatasets(outdoors),
		...costDatasets(cost),
		...civicDatasets(civic)
	];
	const registry = createDatasetRegistry(defs, deps.signal, { deadlineMs: deps.deadlineMs });
	const earthquakes = writable<NewsItem[]>([]);
	const seed = deps.initialSnapshot ?? null;
	const snapshot = writable<NewsSnapshotView | null>(seed);
	const fixIt = writable<NewsItem[] | null>(null);
	const blotter = writable<BlotterRead | null>(null);
	// A seeded read is ok as of the snapshot's own generatedAt, never the request time.
	const parts = writable<Partial<Record<TvNewsPart, PartRecord>>>(
		seed
			? { snapshot: { outcome: seededSnapshotOutcome(seed), hadSuccess: true, observedAt: null } }
			: {}
	);
	const brief = createBriefStore(deps.briefFetchers ?? BRIEF_FETCHERS, deps.signal, {
		deadlineMs: deps.deadlineMs
	});
	const advisories = createAdvisoryFeed({
		fetch: deps.fetchAdvisories ?? ((signal) => fetchMarinAdvisories({ signal })),
		signal: deps.signal,
		now,
		initial: deps.initialAdvisories
	});
	let location: LocationPreset | null = null;

	// v2 owns the news store while mounted (TV slice 3's claim): writes without
	// this token (a destroyed legacy controller, a late TV) are dropped.
	let claim: StoreClaim | null = null;
	// Store notifications run synchronously and may dispose the owner mid-refresh:
	// every write re-checks it.
	const live = () => !deps.signal.aborted;
	const newsLoader = createTvNewsLoader({
		sources:
			deps.newsSources ??
			v2NewsSources(deps.signal, {
				now,
				onTransit: (reads) => {
					if (live()) transit.set({ reads, error: null });
				},
				onBlotter: (read) => {
					if (live()) blotter.set(read);
				}
			}),
		signal: deps.signal,
		initial: seed,
		reset: () => {
			claim = news.claim();
		},
		commit: (category, items, keep) => {
			if (live()) news.setItems(category, items, { keep, owner: claim?.token });
			// v2's own 311 layer takes every report: the reader already placed each in Marin, and the
			// news-wire text filter would drop a located report whose text names no town (Codex r3 #1).
			if (live() && category === '311') fixIt.set(items);
		},
		onEarthquakes: (items) => {
			if (live()) earthquakes.set(items);
		},
		onSnapshotApplied: (view) => {
			if (live()) snapshot.set(view);
		},
		onPartSettled: (part, outcome) => {
			if (!live()) return;
			if (part === 'transit' && !outcome.ok)
				transit.update((t) => ({ ...t, error: outcome.error }));
			// A successful first read with no items commits no category: it is an empty list,
			// never "not read yet" (Codex 9a2 #2). Items, when any, were committed before this.
			if (part === 'seeclickfix' && outcome.ok) fixIt.update((items) => items ?? []);
			parts.update((all) => ({
				...all,
				[part]: {
					outcome,
					hadSuccess: outcome.ok || (all[part]?.hadSuccess ?? false),
					observedAt: outcome.ok ? outcome.observedAt : (all[part]?.observedAt ?? null)
				}
			}));
		},
		now
	});
	const releaseClaim = () => claim?.release();
	if (deps.signal.aborted) releaseClaim();
	else deps.signal.addEventListener('abort', releaseClaim, { once: true });

	const sources = derived(
		[registry.outcomes, parts, snapshot],
		([$outcomes, $parts, $snapshot]): SourceStatusEntry[] => [
			fromSnapshotRead($parts.snapshot?.outcome, $snapshot),
			...($snapshot?.sources ?? []).map(fromSnapshotSource),
			...ADAPTER_PARTS.map((p) =>
				fromLoaderPart(
					p,
					$parts[p]?.outcome,
					$parts[p]?.hadSuccess ?? false,
					$parts[p]?.observedAt ?? null
				)
			),
			...defs
				.filter((d) => d.id in DATASET_POLICY)
				.map((d) => datasetEntry(d.id, d.name, $outcomes[d.id], d.maxAgeMs))
		]
	);

	let started = false;
	let lastCycleAt = -Infinity;
	let running: Promise<void> | null = null;
	const cycling = writable(false);

	function cycle(): Promise<void> {
		if (running) return running;
		lastCycleAt = now();
		cycling.set(true);
		running = Promise.all([
			registry.refresh('essential'),
			registry.refresh('detail'),
			newsLoader.refresh(),
			advisories.refresh(),
			location ? brief.load(location) : undefined
		])
			.then(() => undefined)
			.finally(() => {
				running = null;
				cycling.set(false);
			});
		return running;
	}

	return {
		start() {
			if (started) return running ?? Promise.resolve();
			started = true;
			return cycle();
		},
		refresh({ force = false } = {}) {
			if (deps.signal.aborted || !started) return Promise.resolve();
			if (running) return running;
			if (!force && now() - lastCycleAt < V2_MIN_REFRESH_GAP_MS) return Promise.resolve();
			return cycle();
		},
		refreshIfDue() {
			if (deps.signal.aborted || !started || now() - lastCycleAt < V2_REFRESH_MS)
				return running ?? Promise.resolve();
			return running ?? cycle();
		},
		ensure: (id) => registry.ensure(id),
		cycling: { subscribe: cycling.subscribe },
		snapshot: { subscribe: snapshot.subscribe },
		fixIt: { subscribe: fixIt.subscribe },
		blotter: { subscribe: blotter.subscribe },
		healthReport: { subscribe: healthReport.subscribe },
		transit: { subscribe: transit.subscribe },
		ggAlerts: { subscribe: ggAlerts.subscribe },
		emailIntake: { subscribe: emailIntake.subscribe },
		airport: { subscribe: airport.subscribe },
		traffic: { subscribe: traffic.subscribe },
		places: {
			gas: { subscribe: places.gas.subscribe },
			ev: { subscribe: places.ev.subscribe },
			coffee: { subscribe: places.coffee.subscribe },
			fitness: { subscribe: places.fitness.subscribe }
		},
		marine: { subscribe: outdoors.marine.subscribe },
		fires: { subscribe: outdoors.fires.subscribe },
		quakesWeek: { subscribe: outdoors.quakesWeek.subscribe },
		airQuality: { subscribe: outdoors.airQuality.subscribe },
		trails: { subscribe: outdoors.trails.subscribe },
		wastewater: { subscribe: outdoors.wastewater.subscribe },
		rareTests: { subscribe: outdoors.rareTests.subscribe },
		cost: { subscribe: cost.subscribe },
		civic: { subscribe: civic.subscribe },
		datasetOutcomes: registry.outcomes,
		datasetNames: Object.fromEntries(defs.map((d) => [d.id, d.name])),
		brief: { subscribe: brief.subscribe },
		enableBriefDetail: () => brief.enableDetail(),
		disableBriefDetail: () => brief.disableDetail(),
		enableBriefStation: () => brief.enableStation(),
		advisories: { subscribe: advisories.subscribe },
		setLocation(preset) {
			if (location?.id === preset.id) return;
			location = preset;
			// A town switch is the user asking; it is not held to the refresh gap.
			if (started && !deps.signal.aborted) void brief.load(preset);
		},
		earthquakes: { subscribe: earthquakes.subscribe },
		sources,
		camHeadings: createCamHeadings({
			load: deps.loadCamHeadings ?? ((signal) => fetchCamHeadings(signal)),
			signal: deps.signal
		})
	};
}
