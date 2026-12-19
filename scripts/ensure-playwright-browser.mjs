#!/usr/bin/env node
/**
 * Run by sync-runner.sh before any sync script that imports Playwright.
 * Installs the headless shell this repo's Playwright pins if it is missing.
 */
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { ensureBrowser } from './lib/playwright-browser.mjs';

const result = await ensureBrowser({
	launch: () => chromium.launch({ headless: true }),
	install: async () => {
		console.log('[ensure-browser] Playwright browser missing; installing chromium-headless-shell');
		// Stop the install itself inside sync-runner's 600 s watchdog, which only
		// signals this process and would leave a hung download running.
		execFileSync('npx', ['playwright', 'install', 'chromium-headless-shell'], {
			stdio: 'inherit',
			timeout: 480_000
		});
	}
});
console.log(`[ensure-browser] ${result}`);
