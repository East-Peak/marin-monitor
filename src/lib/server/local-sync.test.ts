/**
 * Scrapers whose targets block datacenter IPs (Toast, Instacart, PlumpJack,
 * Ikon, Thumbtack) run on the Mac mini via launchd, not GitHub Actions
 * (decided 2026-09-29). These tests keep the launchd wiring coherent and make
 * sure no source ever has two writers.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
/** COSTDATA-1's published series, read weekly ahead of the Lifestyle run. */
const PUBLISHED_JOBS = [
	'usda-food-plans',
	'pge-ev2',
	'range-rover-lease',
	'redfin-cities',
	'bls-food-at-home'
];
const LOCAL_JOBS = ['coffee-index', 'cappuccino', 'wine-index', 'dog-walker', ...PUBLISHED_JOBS];
const runner = read('scripts/sync-runner.sh');
const manager = read('scripts/manage-sync.sh');

describe('residential syncs on launchd', () => {
	it.each(LOCAL_JOBS)('%s has a calendar-scheduled plist that calls sync-runner', (job) => {
		const plist = read(`scripts/launchd/com.marin-monitor.sync-${job}.plist`);
		expect(plist).toContain(`<string>com.marin-monitor.sync-${job}</string>`);
		expect(plist).toContain('scripts/sync-runner.sh</string>');
		expect(plist).toContain(`<string>${job}</string>`);
		expect(plist).toContain('<key>StartCalendarInterval</key>');
		expect(plist).not.toContain('<key>RunAtLoad</key>');
	});

	it.each(LOCAL_JOBS)('%s is a residential job in sync-runner with a script on disk', (job) => {
		expect(runner).toMatch(new RegExp(`\\b${job}\\b[^\\n]*\\)\\n\\s+unset SCRAPE_PROXY_URL`));
		expect(existsSync(join(ROOT, `scripts/sync-${job}.mjs`))).toBe(true);
	});

	it('manage-sync installs every plist in scripts/launchd', () => {
		const plists = readdirSync(join(ROOT, 'scripts/launchd'))
			.filter((f) => f.endsWith('.plist'))
			.map((f) => f.replace(/\.plist$/, ''));
		for (const name of plists) expect(manager).toContain(`"${name}"`);
	});

	it.each([
		['grocery-basket', '2026-11-03'],
		['rivian-lease', '2026-11-03'],
		['ikon-pass', '2026-11-13']
	])(
		'%s is stopped (COSTDATA Q1, publisher terms): not installed, refused by the runner and the script',
		(job, day) => {
			expect(manager).not.toContain(`"com.marin-monitor.sync-${job}"`);
			expect(existsSync(join(ROOT, `scripts/launchd/com.marin-monitor.sync-${job}.plist`))).toBe(
				false
			);
			expect(runner).toMatch(new RegExp(`\\b${job}\\b[^\\n]*\\)\\n\\s+# Stopped ${day}`));
			expect(read(`scripts/sync-${job}.mjs`)).toMatch(
				new RegExp(`stopped ${day}[\\s\\S]*process\\.exit\\(0\\)`)
			);
		}
	);

	it('gives residential jobs the blob token only, never the scrape proxy', () => {
		expect(runner).toMatch(/unset SCRAPE_PROXY_URL SCRAPE_PROXY_SECRET/);
		// The token comes from 1Password through a pointer file that names it and nothing else.
		expect(runner).toMatch(/--env-file scripts\/launchd\/sync\.env\.op/);
		expect(read('scripts/launchd/sync.env.op').trim().split('\n')).toEqual([
			'BLOB_READ_WRITE_TOKEN=op://marin-monitor/blob-read-write-token/credential'
		]);
		expect(runner).not.toContain('.env.local');
		expect(runner).not.toMatch(/source .*\.env/);
	});

	it.each(LOCAL_JOBS)('%s has no GitHub workflow (one writer per blob)', (job) => {
		expect(existsSync(join(ROOT, `.github/workflows/sync-${job}.yml`))).toBe(false);
		expect(read('.github/workflows/sync-keepalive.yml')).not.toContain(`sync-${job}.yml`);
	});

	it('vercel.json schedules exactly these crons', () => {
		const { crons } = JSON.parse(read('vercel.json')) as { crons: { path: string }[] };
		expect(crons.map((c) => c.path.replace('/api/cron/', ''))).toEqual([
			'sync-activity',
			'sync-police',
			'sync-housing',
			'sync-gas-prices',
			'sync-ev-charging',
			'sync-school-tuition',
			'sync-fitness',
			'sync-driveway',
			'sync-composite',
			'sync-lifestyle',
			'sync-311',
			'check-freshness',
			'produce-news',
			'sync-gg-alerts'
		]);
	});

	it('coffee and cappuccino finish before the Monday composite cron reads them', () => {
		// vercel.json: sync-composite at 14:00 UTC Monday = 06:00/07:00 Pacific.
		expect(read('vercel.json')).toMatch(
			/"path": "\/api\/cron\/sync-composite", "schedule": "0 14 \* \* 1"/
		);
		for (const job of ['coffee-index', 'cappuccino']) {
			const plist = read(`scripts/launchd/com.marin-monitor.sync-${job}.plist`);
			expect(plist).toMatch(/<key>Weekday<\/key>\s*<integer>1<\/integer>/);
			const hour = Number(/<key>Hour<\/key>\s*<integer>(\d+)<\/integer>/.exec(plist)?.[1]);
			expect(hour, job).toBeLessThan(5);
		}
	});

	it('the published-series syncs finish before the Monday Lifestyle run reads them', () => {
		// vercel.json: sync-lifestyle at 14:30 UTC Monday = 06:30/07:30 Pacific.
		expect(read('vercel.json')).toMatch(
			/"path": "\/api\/cron\/sync-lifestyle", "schedule": "30 14 \* \* 1"/
		);
		for (const job of PUBLISHED_JOBS) {
			const plist = read(`scripts/launchd/com.marin-monitor.sync-${job}.plist`);
			expect(plist).toMatch(/<key>Weekday<\/key>\s*<integer>1<\/integer>/);
			const hour = Number(/<key>Hour<\/key>\s*<integer>(\d+)<\/integer>/.exec(plist)?.[1]);
			expect(hour, job).toBeLessThan(6);
		}
	});

	it('kills a hung residential job instead of blocking every later run', () => {
		expect(runner).toMatch(/run_with_timeout \d+ node scripts\/sync-\$\{JOB\}\.mjs/);
		expect(runner).toMatch(/kill -TERM "\$pid"/);
	});

	it('repairs a missing Playwright browser before any job that uses one', () => {
		// 2026-12-14: a pruned shared browser cache silently broke both coffee syncs.
		expect(runner).toMatch(
			/grep -q playwright "scripts\/sync-\$\{JOB\}\.mjs"[\s\S]*node scripts\/ensure-playwright-browser\.mjs[\s\S]*run_with_timeout \d+ node scripts\/sync-\$\{JOB\}\.mjs/
		);
		expect(existsSync(join(ROOT, 'scripts/ensure-playwright-browser.mjs'))).toBe(true);
	});

	it('reports how a residential job ended, whatever ended it', () => {
		// Set before the browser repair and the sync, so a failure in either is reported.
		expect(runner).toMatch(
			/trap '.*record-job-run\.mjs "\$JOB" "\$status".*' EXIT[\s\S]*ensure-playwright-browser[\s\S]*sync-\$\{JOB\}\.mjs/
		);
	});

	it('fails loudly when 1Password returns no blob token', () => {
		expect(runner).toMatch(
			/\[\[ -n "\$BLOB_READ_WRITE_TOKEN" \]\] \|\| \{ echo .*BLOB_READ_WRITE_TOKEN.*; exit 1; \}/
		);
	});
});
