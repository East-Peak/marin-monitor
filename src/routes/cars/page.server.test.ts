import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { tryReadBlobText, env } = vi.hoisted(() => ({
	tryReadBlobText: vi.fn(),
	env: {} as Record<string, string | undefined>
}));
vi.mock('$lib/server/blob-endpoint', () => ({ tryReadBlobText }));
vi.mock('$env/dynamic/private', () => ({ env }));

import { load } from './+page.server';

const FIXTURE = 'tests/e2e/fixtures/driveway.json';
const stored = readFileSync(FIXTURE, 'utf8');

async function run() {
	const headers: Record<string, string> = {};
	const data = (await load({
		setHeaders: (h: Record<string, string>) => Object.assign(headers, h)
	} as never)) as { cars: { total: number } | null };
	return { data, headers };
}

beforeEach(() => {
	tryReadBlobText.mockReset();
	for (const k of Object.keys(env)) delete env[k];
});

describe('/cars load', () => {
	it('serves the stored count, cacheable', async () => {
		tryReadBlobText.mockResolvedValue({ ok: true, text: stored });
		const { data, headers } = await run();
		expect(data.cars?.total).toBe(214_976);
		expect(headers['Cache-Control']).toContain('s-maxage');
	});

	it.each([
		['a failed read', { ok: false, error: {} }],
		['an older shape', { ok: true, text: '{"current":{"dataYear":2026},"history":[]}' }]
	])('%s is no count, and never cached', async (_name, read) => {
		tryReadBlobText.mockResolvedValue(read);
		const { data, headers } = await run();
		expect(data.cars).toBeNull();
		expect(headers['Cache-Control']).toBe('private, no-store');
	});

	it('reads the test file only outside production', async () => {
		tryReadBlobText.mockResolvedValue({ ok: false, error: {} });
		env.DRIVEWAY_FIXTURE = FIXTURE;
		expect((await run()).data.cars?.total).toBe(214_976);
		env.VERCEL_ENV = 'production';
		expect((await run()).data.cars).toBeNull();
	});
});
