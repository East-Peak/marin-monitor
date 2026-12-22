import type { SectionId } from './section-prefs';

export interface V2Section {
	id: SectionId;
	title: string;
}

/** Below the map, in page order (spec §2.7). Getting Around sits directly under the map. */
export const V2_SECTIONS: readonly V2Section[] = [
	{ id: 'outdoors', title: 'Outdoors & Conditions' },
	{ id: 'news', title: 'News & Civic' },
	{ id: 'cost', title: 'Cost & Character' },
	{ id: 'events', title: 'Events & Sports' }
];
