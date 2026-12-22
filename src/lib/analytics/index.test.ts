import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as { PUBLIC_POSTHOG_KEY?: string });
vi.mock('$env/dynamic/public', () => ({ env }));
const send = vi.hoisted(() => vi.fn());
vi.mock('./send', () => ({ send }));

import { oncePerClick, track } from './index';

const settled = () => new Promise((done) => setTimeout(done));

beforeEach(() => {
	send.mockClear();
	delete env.PUBLIC_POSTHOG_KEY;
});

describe('track', () => {
	it('is fully off without a key', async () => {
		track('$pageview');
		await settled();
		expect(send).not.toHaveBeenCalled();
	});

	it('hands the sender the moment of the call, not of the send', async () => {
		env.PUBLIC_POSTHOG_KEY = 'phc_x';
		history.pushState({}, '', '/map');
		track('map_opened', { from: 'expand_link' });
		history.pushState({}, '', '/');
		await settled();
		expect(send).toHaveBeenCalledWith(
			'phc_x',
			'map_opened',
			{ from: 'expand_link' },
			expect.objectContaining({ href: expect.stringMatching(/\/map$/) })
		);
	});
});

describe('oncePerClick', () => {
	it('counts the first of the pins one click reaches, and the next click again', async () => {
		const seen: string[] = [];
		const picked = oncePerClick((id: string) => seen.push(id));
		picked('news:a');
		picked('gas:b');
		await settled();
		picked('gas:b');
		expect(seen).toEqual(['news:a', 'gas:b']);
	});
});
