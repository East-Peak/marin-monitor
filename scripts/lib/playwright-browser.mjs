/**
 * Make sure Playwright's pinned browser can start before a scraper needs it.
 *
 * The browser lives in the shared ~/Library/Caches/ms-playwright cache, and a
 * Playwright install in another project can prune the revision this repo pins.
 * On a missing executable, install it once and check again; any other launch
 * failure is the scraper's problem, not this one's, so it is passed through.
 */
const MISSING = /Executable doesn't exist/;

/**
 * @param {{ launch: () => Promise<{ close: () => Promise<void> }>, install: () => Promise<void> }} deps
 * @returns {Promise<'present' | 'installed'>}
 */
export async function ensureBrowser({ launch, install }) {
	try {
		await (await launch()).close();
		return 'present';
	} catch (error) {
		if (!MISSING.test(String(error?.message))) throw error;
	}
	await install();
	await (await launch()).close();
	return 'installed';
}
