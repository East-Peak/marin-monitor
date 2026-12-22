/**
 * Every event and property that may leave the page, as closed lists of public ids. `allowed` is
 * the one gate: an unlisted event is dropped, as is an unlisted property or value, so no typed
 * text, place, headline or coordinate has a way out.
 */
import { CAMERAS } from '$lib/config/cameras';
import { MARIN_TOWNS } from '$lib/config/towns';
import { LAYER_PREF_IDS, MORE_IDS, SECTION_IDS } from '$lib/dashboard/section-prefs';
import { V2_SECTIONS } from '$lib/dashboard/v2-sections';
import { SECTIONS } from '$lib/lifestyle/model';

type Check = (value: unknown) => boolean;

const oneOf =
	(values: readonly string[]): Check =>
	(value) =>
		typeof value === 'string' && values.includes(value);
const flag: Check = (value) => typeof value === 'boolean';
/** A bare host name: no scheme, path, query or address-like text. */
const domain: Check = (value) =>
	typeof value === 'string' && /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(value);

/** The Cost households' slugs, held to the sheets by test (the sheets are too big to send). */
export const HOUSEHOLDS = ['larkspur', 'mill-valley', 'ross'] as const;

/** Where on the page an outbound link sat. */
export const LINK_SECTIONS = [
	...SECTION_IDS,
	'map',
	'lately',
	'cameras',
	'detail',
	'cost',
	'other'
] as const;
export type LinkSection = (typeof LINK_SECTIONS)[number];

const IN_VIEW = [
	'news',
	'311',
	'quake',
	'traffic',
	'fire',
	'gas',
	'ev',
	'coffee',
	'fitness',
	'airport',
	'cams',
	'shows',
	'blotter'
];

const EVENTS = {
	$pageview: {},
	town_selected: {
		town: oneOf(['all', ...MARIN_TOWNS.map((t) => t.slug)]),
		via: oneOf(['picker', 'map'])
	},
	map_opened: { from: oneOf(['expand_link', 'explore_link', 'link']) },
	map_item_selected: { layer: oneOf(IN_VIEW), via: oneOf(['list', 'map']) },
	map_layer_toggled: { layer: oneOf(LAYER_PREF_IDS), on: flag },
	camera_opened: { camera: oneOf(CAMERAS.map((c) => c.id)), from: oneOf(['tile', 'map']) },
	section_toggled: { section: oneOf([...SECTION_IDS, ...MORE_IDS]), open: flag },
	detail_opened: {
		kind: oneOf(['advisory', 'getting_around', 'coverage', 'source_health'])
	},
	outbound_link_clicked: { domain, section: oneOf(LINK_SECTIONS) },
	issue_opened: {},
	cost_household_opened: { household: oneOf(HOUSEHOLDS), via: oneOf(['link', 'picker']) },
	cost_line_opened: {
		household: oneOf([...HOUSEHOLDS, 'compare']),
		section: oneOf(SECTIONS)
	},
	settings_changed: {
		setting: oneOf(['theme', 'ui_scale', 'default_location', 'cameras', 'sections_reset']),
		theme: oneOf(['dark', 'light'])
	},
	data_error_shown: {
		panel: oneOf([
			'Map',
			'Latest reporting',
			...V2_SECTIONS.map((s) => s.title),
			'Getting Around',
			'Weather',
			'Tide',
			'Advisories'
		]),
		state: oneOf(['partial', 'stale', 'unavailable', 'unknown'])
	}
} satisfies Record<string, Record<string, Check>>;

export type EventName = keyof typeof EVENTS;
export type EventProps = Readonly<Record<string, unknown>>;

/** The properties of `event` that may be sent; null when the event itself may not. */
export function allowed(event: string, props: EventProps): Record<string, unknown> | null {
	if (!Object.hasOwn(EVENTS, event)) return null;
	const checks: Record<string, Check> = EVENTS[event as EventName];
	return Object.fromEntries(
		Object.entries(props).filter(
			([name, value]) => Object.hasOwn(checks, name) && checks[name](value)
		)
	);
}
