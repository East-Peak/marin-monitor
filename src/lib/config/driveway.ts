// src/lib/config/driveway.ts

import type { FuelType } from '$lib/types/driveway';

/** Blob storage key */
export const DRIVEWAY_BLOB_KEY = 'marin-driveway.json';

/** Max history entries (one per data year, ~10 years of DMV data) */
export const MAX_DRIVEWAY_HISTORY = 10;

/** Accent color with transparency for area fills */
export const DRIVEWAY_ACCENT_FILL = 'rgba(99, 102, 241, 0.1)';

/** California open-data CKAN API. */
export const CKAN_API_BASE = 'https://data.ca.gov/api/3/action';

/**
 * DMV "Vehicle Fuel Type Count by Zip Code". A new CSV resource is added each
 * year and old ones are retired, so the resource is resolved via package_show.
 */
export const DMV_PACKAGE_ID = 'vehicle-fuel-type-count-by-zip-code';

/** Columns the SQL reads, beside the ZIP column, whose spelling varies; the resource must have all of them. */
export const DMV_REQUIRED_COLUMNS = [
	'Date',
	'Fuel',
	'Make',
	'Model Year',
	'Duty',
	'Vehicles'
] as const;

/** Every Marin ZIP code, post-office boxes included: cars are registered to those too. */
export const MARIN_ZIPS = [
	'94901',
	'94903',
	'94904',
	'94912',
	'94913',
	'94914',
	'94915',
	'94920',
	'94924',
	'94925',
	'94929',
	'94930',
	'94933',
	'94937',
	'94938',
	'94939',
	'94940',
	'94941',
	'94942',
	'94945',
	'94946',
	'94947',
	'94948',
	'94949',
	'94950',
	'94956',
	'94957',
	'94960',
	'94963',
	'94964',
	'94965',
	'94966',
	'94970',
	'94971',
	'94973',
	'94974',
	'94976',
	'94977',
	'94978',
	'94979',
	'94998'
] as const;

/** Human-readable labels for fuel types */
export const FUEL_TYPE_LABELS: Record<FuelType, string> = {
	gasoline: 'Gasoline',
	'battery-electric': 'Battery Electric',
	hybrid: 'Hybrid',
	'plug-in-hybrid': 'Plug-in Hybrid',
	diesel: 'Diesel',
	'flex-fuel': 'Flex Fuel',
	hydrogen: 'Hydrogen',
	other: 'Other'
};

/** Colors for fuel type visualization */
export const FUEL_TYPE_COLORS: Record<FuelType, string> = {
	gasoline: '#94a3b8', // slate
	'battery-electric': '#22c55e', // green
	hybrid: '#3b82f6', // blue
	'plug-in-hybrid': '#8b5cf6', // purple
	diesel: '#f59e0b', // amber
	'flex-fuel': '#f97316', // orange
	hydrogen: '#06b6d4', // cyan
	other: '#6b7280' // gray
};

/** Display order for fuel types */
export const FUEL_TYPE_ORDER: FuelType[] = [
	'gasoline',
	'battery-electric',
	'hybrid',
	'plug-in-hybrid',
	'diesel',
	'flex-fuel',
	'hydrogen',
	'other'
];

/**
 * Mapping from DMV "Fuel Type" field values to our FuelType enum.
 * The DMV dataset uses short codes like "Gasoline", "Battery Electric (BEV)", etc.
 */
export const DMV_FUEL_TYPE_MAP: Record<string, FuelType> = {
	Gasoline: 'gasoline',
	'Battery Electric': 'battery-electric',
	'Battery Electric (BEV)': 'battery-electric',
	'Hybrid Gasoline': 'hybrid',
	'Plug-in Hybrid': 'plug-in-hybrid',
	'Plug-in Hybrid (PHEV)': 'plug-in-hybrid',
	'Diesel and Diesel Hybrid': 'diesel',
	'Flex-Fuel': 'flex-fuel',
	'Hydrogen Fuel Cell': 'hydrogen',
	'plug-in hydrogen': 'hydrogen',
	'Natural Gas': 'other',
	Unk: 'other',
	Other: 'other'
};

/**
 * Marin total from the 1/1/2024 DMV release, the reference for a plausibility
 * check: a live total far from it means a broken query, not a changed county.
 */
export const MARIN_2024_TOTAL_VEHICLES = 213_375;
export const MARIN_TOTAL_TOLERANCE = 0.15;
