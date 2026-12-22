import { describe, expect, it } from 'vitest';
import { MARIN_TOWNS } from '$lib/config/towns';
import { CAMERAS } from '$lib/config/cameras';
import { SHEETS } from '$lib/lifestyle/sheets';
import { townSlug } from '$lib/lifestyle/view';
import { allowed, HOUSEHOLDS } from './events';

describe('the allowlist at the send boundary', () => {
	it('drops an event that is not listed', () => {
		expect(allowed('typed_search', { q: 'Ross' })).toBeNull();
		expect(allowed('toString', {})).toBeNull();
	});

	it('drops a property that is not listed', () => {
		expect(allowed('issue_opened', { place: '12 Oak St', title: 'x' })).toEqual({});
		expect(allowed('town_selected', { town: 'ross', via: 'picker', q: 'ro' })).toEqual({
			town: 'ross',
			via: 'picker'
		});
	});

	it('drops a free-text value in a listed property', () => {
		const text = 'my house at 12 Oak St';
		expect(allowed('town_selected', { town: text, via: text })).toEqual({});
		expect(allowed('camera_opened', { camera: text })).toEqual({});
		expect(allowed('outbound_link_clicked', { domain: text, section: text })).toEqual({});
		expect(allowed('outbound_link_clicked', { domain: 'a.com/path?q=1' })).toEqual({});
		expect(allowed('map_layer_toggled', { layer: text, on: 'yes' })).toEqual({});
		expect(allowed('cost_line_opened', { household: text, section: text })).toEqual({});
	});

	it('keeps the public ids', () => {
		for (const town of MARIN_TOWNS)
			expect(allowed('town_selected', { town: town.slug })).toEqual({ town: town.slug });
		for (const cam of CAMERAS)
			expect(allowed('camera_opened', { camera: cam.id })).toEqual({ camera: cam.id });
		expect(allowed('outbound_link_clicked', { domain: 'www.marinij.com' })).toEqual({
			domain: 'www.marinij.com'
		});
	});

	it('names exactly the households the Cost pages have', () => {
		expect([...HOUSEHOLDS].sort()).toEqual(SHEETS.map((s) => townSlug(s.town)).sort());
	});
});
