/**
 * The coffee scrapers launch Playwright's headless Chromium from the shared
 * ~/Library/Caches/ms-playwright cache. On 2026-12-14 another project's
 * install pruned the revision this repo pins, both Monday runs died with
 * "Executable doesn't exist", and health went 503 a few days later.
 * ensureBrowser makes the runner repair that before the job starts.
 */
import { describe, expect, it, vi } from 'vitest';
import { ensureBrowser } from '../../../scripts/lib/playwright-browser.mjs';

const missing = () =>
	new Error(
		"browserType.launch: Executable doesn't exist at /cache/chromium_headless_shell-1243/chrome-headless-shell"
	);
const closable = () => ({ close: vi.fn(async () => {}) });

describe('ensureBrowser', () => {
	it('does nothing when the pinned browser launches', async () => {
		const browser = closable();
		const install = vi.fn();
		const result = await ensureBrowser({ launch: async () => browser, install });
		expect(result).toBe('present');
		expect(install).not.toHaveBeenCalled();
		expect(browser.close).toHaveBeenCalled();
	});

	it('installs the browser when its executable is missing, then checks again', async () => {
		const browser = closable();
		const launch = vi.fn().mockRejectedValueOnce(missing()).mockResolvedValueOnce(browser);
		const install = vi.fn(async () => {});
		const result = await ensureBrowser({ launch, install });
		expect(result).toBe('installed');
		expect(install).toHaveBeenCalledOnce();
		expect(launch).toHaveBeenCalledTimes(2);
		expect(browser.close).toHaveBeenCalled();
	});

	it('fails when the browser is still missing after installing', async () => {
		const launch = vi.fn().mockRejectedValue(missing());
		await expect(ensureBrowser({ launch, install: async () => {} })).rejects.toThrow(
			/Executable doesn't exist/
		);
	});

	it('does not install for other launch failures', async () => {
		const install = vi.fn();
		const launch = vi
			.fn()
			.mockRejectedValue(new Error('Target page, context or browser has been closed'));
		await expect(ensureBrowser({ launch, install })).rejects.toThrow(/has been closed/);
		expect(install).not.toHaveBeenCalled();
	});
});
