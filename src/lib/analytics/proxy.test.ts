import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('the /ingest proxy', () => {
	// `:path*` drops a trailing slash, so `/ingest/i/v0/e/` would fall through to a 404.
	it('rewrites with a source that keeps the trailing slash the sender uses', () => {
		const { rewrites } = JSON.parse(readFileSync(resolve('vercel.json'), 'utf8'));
		expect(rewrites).toEqual([
			{ source: '/ingest/(.*)', destination: 'https://us.i.posthog.com/$1' }
		]);
	});
});
