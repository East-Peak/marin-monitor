// src/lib/config/wine.ts

import type { WineCategory } from '$lib/types/wine';

/** Blob storage key */
export const WINE_INDEX_BLOB_KEY = 'marin-wine-index.json';

/** Wine accent color (deep purple/wine) */
export const WINE_ACCENT = '#7c3aed';

/** Wine accent color with transparency for area fills */
export const WINE_ACCENT_FILL = 'rgba(124, 58, 237, 0.1)';

/** Category display order */
export const WINE_CATEGORY_ORDER: WineCategory[] = ['napa-sonoma', 'burgundy', 'champagne'];
