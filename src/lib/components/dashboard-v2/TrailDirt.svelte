<!-- Trail dirt: hero, muddy, firm or dusty for quick- and slow-drying trails, and until when. -->
<script lang="ts">
	import type { TrailWeather } from '$lib/api/marin/trail-weather';
	import type { Measured } from '$lib/dashboard/measured';
	import { dirtStops, trailDirt } from '$lib/dashboard/trail-dirt';
	import CardSource from './CardSource.svelte';
	import ChartReadout from './ChartReadout.svelte';
	import TrailDirtChart from './TrailDirtChart.svelte';

	let { measured, now }: { measured: Measured<TrailWeather>; now: number } = $props();

	const dirt = $derived(measured.kind === 'value' ? trailDirt(measured.value.hours, now) : null);
	const stops = $derived(dirt ? dirtStops(dirt) : []);
	const domain = $derived<[number, number]>([
		dirt?.points[0].atMs ?? 0,
		dirt?.points.at(-1)?.atMs ?? 1
	]);
	const kinds = [
		{ id: 'quick', name: 'Quick to dry', where: 'sunny, gravelly' },
		{ id: 'slow', name: 'Slow to dry', where: 'shady, loamy' }
	] as const;
	/** Phone only: the chart waits behind a tap, to keep the page short. */
	let open = $state(false);
	const id = $props.id();
</script>

<article class="card" data-card="trails">
	<div class="head">
		<h3 data-text-role="label">Trail dirt, estimated</h3>
		{#if dirt}
			<button
				type="button"
				class="hit-44"
				data-trail-toggle
				data-text-role="meta"
				aria-expanded={open}
				aria-controls="{id}-more"
				onclick={() => (open = !open)}>{open ? 'Hide the week' : 'Show the week'}</button
			>
		{/if}
	</div>
	{#if dirt}
		<div class="body">
			<div class="now">
				<dl class="kinds">
					{#each kinds as k (k.id)}
						<div class="kind {k.id}" data-kind={k.id}>
							<dt class="muted" data-text-role="meta">
								{k.name}<span class="where">{` · ${k.where}`}</span>
							</dt>
							<dd class="state {dirt[k.id].state.toLowerCase()}" data-state data-text-role="value">
								{dirt[k.id].state}
							</dd>
							<dd class="note" data-note data-text-role="label">{dirt[k.id].note}</dd>
						</div>
					{/each}
				</dl>
				<p class="muted rain" class:open data-rain data-text-role="meta">{dirt.rain}</p>
			</div>
			<div class="more" class:open id="{id}-more">
				<TrailDirtChart {dirt}>
					{#snippet wrap(plot)}
						<ChartReadout
							label="Trail dirt, six days back and six ahead"
							{stops}
							plot={{ domain, left: 0, right: 1, width: 1 }}
							start={stops.findIndex((s) => s.at === dirt.nowMs)}
							color="var(--trail-quick)"
						>
							{@render plot()}
						</ChartReadout>
					{/snippet}
				</TrailDirtChart>
				<p class="muted" data-text-role="meta">
					Estimated from rain and drying, not a trail report. Leaving a mark? Turn around, and check
					for closures.
				</p>
			</div>
		</div>
	{:else}
		<p class="muted" data-text-role="body">
			{measured.kind === 'loading' ? 'Loading trail dirt…' : 'Trail dirt unavailable'}
		</p>
	{/if}
	<CardSource lines={[{ measured, verb: 'checked' }]} {now} />
</article>

<style>
	.card {
		--trail-quick: #fbbf24;
		--trail-slow: #c4b5fd;
		--trail-hero: #6ee7b7;
		--trail-muddy: #fb923c;
		display: flex;
		flex-direction: column;
		gap: var(--v2-s2);
		min-width: 0;
		padding: var(--v2-s3) 14px;
		border: 1px solid var(--border-light);
		border-radius: 8px;
	}
	:global([data-theme='light']) .card {
		--trail-quick: #b45309;
		--trail-slow: #7c3aed;
		--trail-hero: #047857;
		--trail-muddy: #b45309;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 var(--v2-s3);
	}
	h3 {
		margin: 0;
		color: var(--text-muted);
		font-weight: 400;
	}
	.muted {
		margin: 0;
		color: var(--text-muted);
	}
	.body {
		display: grid;
		grid-template-columns: minmax(15rem, 1fr) minmax(0, 2.4fr);
		align-items: start;
		gap: var(--v2-s3) var(--v2-s5);
		min-width: 0;
	}
	.now {
		display: grid;
		gap: var(--v2-s3);
		min-width: 0;
	}
	.kinds {
		display: grid;
		gap: var(--v2-s3);
		margin: 0;
	}
	.kind {
		min-width: 0;
		padding-left: 10px;
		border-left: 4px solid var(--trail-quick);
	}
	.kind.slow {
		border-color: var(--trail-slow);
	}
	dd {
		margin: 0;
	}
	.note {
		color: var(--text-secondary);
	}
	.hero {
		color: var(--trail-hero);
	}
	.muddy {
		color: var(--trail-muddy);
	}
	.raining {
		color: var(--accent);
	}
	.more {
		display: grid;
		gap: var(--v2-s1);
		min-width: 0;
	}
	button {
		display: none;
		padding: 0;
		border: 0;
		background: none;
		color: var(--accent);
		font: inherit;
		cursor: pointer;
	}
	button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	@media (max-width: 767px) {
		.card {
			gap: var(--v2-s1);
			padding-block: var(--v2-s2);
		}
		.body {
			grid-template-columns: minmax(0, 1fr);
		}
		.kinds {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 10px;
		}
		.now {
			gap: var(--v2-s2);
		}
		.where,
		.rain:not(.open),
		.more:not(.open) {
			display: none;
		}
		button {
			display: inline-block;
		}
	}
</style>
