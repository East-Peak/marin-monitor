import type { Page } from '@playwright/test';
import type { HousingMetric } from '../../../src/lib/api/marin/housing';
import type { CoffeeData } from '../../../src/lib/types/coffee';
import type { CompositeData } from '../../../src/lib/types/composite';
import type { DrivewayData } from '../../../src/lib/types/driveway';
import type { FitnessData } from '../../../src/lib/types/fitness';
import type { GasPriceData } from '../../../src/lib/types/gas';
import type { GroceryBasketData } from '../../../src/lib/types/grocery';
import type { SchoolIndexData } from '../../../src/lib/types/school';
import type { WineIndexData } from '../../../src/lib/types/wine';

/**
 * The TV's Cost screens' reads, in the app's own types: the shapes are production's, the numbers
 * are samples. Without them these specs passed only on a machine holding the live store's key.
 */
export async function stubTvIndex(page: Page, now = Date.now()) {
	const timestamp = new Date(now - 60 * 60_000).toISOString();
	const read = { timestamp, lastSuccessfulScrapeAt: timestamp };
	const at = { lat: 37.97, lon: -122.53 };

	const composite: CompositeData = {
		current: {
			...read,
			tiers: [
				{
					category: 'daily-life',
					label: 'Daily Life',
					monthlyTotal: 1073,
					baselineTotal: 1153,
					score: 93.1,
					weight: 0.4
				},
				{
					category: 'lifestyle',
					label: 'Lifestyle',
					monthlyTotal: 314,
					baselineTotal: 331,
					score: 94.9,
					weight: 0.25
				},
				{
					category: 'housing',
					label: 'Housing',
					monthlyTotal: 8833,
					baselineTotal: 8566,
					score: 103.1,
					weight: 0.25
				},
				{
					category: 'structural',
					label: 'Structural',
					monthlyTotal: 5353,
					baselineTotal: 5167,
					score: 103.6,
					weight: 0.1
				}
			],
			compositeScore: 97.1,
			marinNumber: {
				total: 22534,
				annualized: 270408,
				items: [
					{
						label: 'Housing (PITI on median home)',
						monthly: 8833,
						source: 'live',
						sourceIndex: 'housing'
					},
					{
						label: 'Private school (1 kid, K-8 avg)',
						monthly: 4103,
						source: 'live',
						sourceIndex: 'school-tuition'
					},
					{ label: 'Therapist (weekly)', monthly: 9598, source: 'static' }
				]
			}
		},
		history: []
	};
	const cappuccino: CoffeeData = {
		current: {
			...read,
			shopCount: 2,
			pricedShopCount: 2,
			liveShopCount: 2,
			fallbackShopCount: 0,
			hardcodedShopCount: 0,
			medianPrice: 5.25,
			avgPrice: 5.25,
			minPrice: 5,
			maxPrice: 5.5,
			shops: [
				{ id: 'equator', name: 'Equator Coffees', town: 'Mill Valley', price: 5 },
				{ id: 'philz', name: 'Philz Coffee', town: 'Corte Madera', price: 5.5 }
			].map((s) => ({
				...s,
				...at,
				address: `1 Main St, ${s.town}`,
				source: 'toast',
				priceSource: 'live',
				isStale: false,
				updateTime: timestamp
			}))
		},
		history: []
	};
	const eggs = { itemId: 'eggs', productName: 'Pasture-raised eggs, 12 ct', onSale: false };
	const grocery: GroceryBasketData = {
		current: {
			...read,
			totalCheapest: 150.4,
			totalExpensive: 192.1,
			itemsFound: 1,
			items: [
				{
					itemId: 'eggs',
					itemName: 'Pasture-raised eggs, 12 ct',
					cheapest: 6.57,
					cheapestStore: 'Walmart',
					mostExpensive: 7.49,
					mostExpensiveStore: 'Sprouts Farmers Market',
					storePrices: [
						{ ...eggs, store: 'Walmart', price: 6.57 },
						{ ...eggs, store: 'Sprouts Farmers Market', price: 7.49 }
					]
				}
			]
		},
		history: [],
		frozen: { asOf: '2026-11-01T17:11:00.558Z', noLongerUpdated: true }
	};
	const wine: WineIndexData = {
		current: {
			...read,
			categories: [
				{
					category: 'napa-sonoma',
					label: 'Napa/Sonoma Cab',
					productCount: 125,
					medianPrice: 65.99,
					minPrice: 14.99,
					maxPrice: 372.99
				}
			],
			staffPicks: [],
			allocatedWines: []
		},
		history: []
	};
	const fitness: FitnessData = {
		current: {
			...read,
			studioCount: 1,
			medianPrice: 32,
			avgPrice: 32,
			minPrice: 32,
			maxPrice: 32,
			medianByType: { yoga: 32 },
			studios: [
				{ id: 'y', name: 'Yoga Studio', town: 'Larkspur', type: 'yoga', dropInPrice: 32, ...at }
			]
		},
		history: []
	};
	const tuition: SchoolIndexData = {
		current: {
			...read,
			medianHouseholdIncome: 145000,
			incomeSource: 'U.S. Census Bureau, American Community Survey',
			incomeYear: '2024',
			tiers: [
				{
					level: 'high',
					label: 'High School (9-12)',
					avgTuition: 64480,
					pctOfMedianIncome: 44.5
				}
			],
			schools: [
				{
					id: 'marin-academy',
					name: 'Marin Academy',
					town: 'San Rafael',
					level: 'high',
					tuition: 64750,
					url: 'https://www.ma.org/',
					...at
				}
			],
			cumulativeK12: 698998
		},
		history: []
	};
	const driveway: DrivewayData = {
		current: {
			...read,
			asOf: '2025-12-31',
			hiddenMakes: 0,
			modelYears: [],
			zips: [],
			mix: [],
			dataYear: 2026,
			totalVehicles: 210429,
			topMakes: [
				{ make: 'Toyota', count: 40967 },
				{ make: 'Tesla', count: 9668 }
			],
			fuelBreakdown: [
				{ fuelType: 'gasoline', count: 153992, pct: 73.18 },
				{ fuelType: 'battery-electric', count: 20407, pct: 9.7 }
			],
			funStats: { rivian: 700, lucid: 60, porsche: 2679, tesla: 9668, hydrogen: 50 }
		},
		history: []
	};
	const gas: GasPriceData = {
		current: {
			...read,
			stationCount: 1,
			avgRegular: 5.4,
			avgMidgrade: null,
			avgPremium: 5.8,
			avgDiesel: 6.1,
			minRegular: 5.4,
			maxRegular: 5.4,
			stations: [
				{
					placeId: 'g',
					name: 'Chevron',
					address: '1 Main St, Novato',
					...at,
					fuelPrices: [{ type: 'REGULAR_UNLEADED', price: 5.4 }]
				}
			]
		},
		history: []
	};
	const housing: HousingMetric[] = [
		{
			month: '2026-11-01',
			medianPrice: 1445158,
			medianPpsf: 827.09,
			inventory: 403,
			daysOnMarket: 30,
			homesSold: 196
		}
	];

	const reads = {
		composite,
		cappuccino,
		'grocery-basket': grocery,
		'wine-index': wine,
		fitness,
		'school-tuition': tuition,
		driveway,
		'gas-prices': gas,
		housing
	};
	for (const [name, body] of Object.entries(reads))
		await page.route(`**/api/data/${name}`, (r) => r.fulfill({ json: body }));
}
