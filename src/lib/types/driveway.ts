// src/lib/types/driveway.ts

/** Fuel type classification for registered vehicles */
export type FuelType =
	| 'gasoline'
	| 'battery-electric'
	| 'hybrid'
	| 'plug-in-hybrid'
	| 'diesel'
	| 'flex-fuel'
	| 'hydrogen'
	| 'other';

/** A vehicle make with its total registration count */
export interface MakeCount {
	make: string;
	count: number;
}

/** A fuel type with its count and percentage of total registrations */
export interface FuelBreakdown {
	fuelType: FuelType;
	count: number;
	pct: number;
}

/** Fun-stat counts for notable makes and fuel types */
export interface DrivewayFunStats {
	rivian: number;
	lucid: number;
	porsche: number;
	tesla: number;
	hydrogen: number;
}

/** One release of the DMV's yearly count, for Marin. */
export interface DrivewayYear {
	/** When this site read the release. */
	timestamp: string;
	/** The day the DMV counted, by its own data: the last day of the year before `dataYear`, or near it. */
	asOf: string;
	/** The release's year: "1/1/2026 …" is 2026. */
	dataYear: number;
	totalVehicles: number;
	topMakes: MakeCount[];
	fuelBreakdown: FuelBreakdown[];
	funStats: DrivewayFunStats;
}

/** One kind of vehicle and how many Marin has. A make the DMV hides or doesn't know is null. */
export interface VehicleMix {
	make: string | null;
	fuelType: FuelType;
	/** A year, "<2012" for everything older, or "unknown". */
	modelYear: string;
	duty: 'light' | 'heavy' | 'unknown';
	count: number;
}

/** The newest release, with the detail only it carries. */
export interface DrivewaySnapshot extends DrivewayYear {
	lastSuccessfulScrapeAt?: string | null;
	/** Vehicles whose make the DMV hides or doesn't know. */
	hiddenMakes: number;
	/** Newest first, then "<2012" and "unknown". */
	modelYears: Array<{ year: string; count: number }>;
	/** Most vehicles first. */
	zips: Array<{ zip: string; total: number; electric: number }>;
	/** The whole count, most common kind first. It has no colors or body types: the DMV publishes neither. */
	mix: VehicleMix[];
}

/** What the monthly job stores. */
export interface DrivewayData {
	current: DrivewaySnapshot | null;
	/** One entry per release, newest first. */
	history: DrivewayYear[];
}
