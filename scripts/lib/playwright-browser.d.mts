/**
 * Type declarations for scripts/lib/playwright-browser.mjs.
 * Used by the TypeScript test file and svelte-check.
 */
export declare function ensureBrowser(deps: {
	launch: () => Promise<{ close: () => Promise<void> }>;
	install: () => Promise<void>;
}): Promise<'present' | 'installed'>;
