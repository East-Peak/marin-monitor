<!-- Cost's cars tile: the electric share of Marin's registered vehicles, in full on /cars. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { measuredLoading, measuredUnavailable, measuredValue } from '$lib/dashboard/measured';
	import type { Measured } from '$lib/dashboard/measured';
	import { carsPage, parseDriveway, type CarsPage } from '$lib/driveway/view';
	import CardSource from './CardSource.svelte';

	/** `line`: the phone's version, a single line (its page has a height limit). */
	let { now, line = false }: { now: number; line?: boolean } = $props();

	const SOURCE = 'California DMV';
	const MAKES_SHOWN = 4;
	let measured = $state.raw<Measured<CarsPage>>(measuredLoading(SOURCE));
	const cars = $derived(measured.kind === 'value' ? measured.value : null);
	const tallest = $derived(Math.max(...(cars?.years.map((y) => y.parts[0].pct) ?? []), 0));

	const num = (n: number) => n.toLocaleString('en-US');
	const pct = (n: number) => `${n.toFixed(1)}%`;
	const day = (iso: string) =>
		new Date(iso).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC'
		});

	// The count changes once a year: one read per visit.
	onMount(() => {
		const owner = new AbortController();
		void read(owner.signal).then((page) => {
			if (owner.signal.aborted) return;
			measured = page
				? measuredValue(page, SOURCE, null)
				: measuredUnavailable(SOURCE, "couldn't be read");
		});
		return () => owner.abort();
	});

	async function read(signal: AbortSignal): Promise<CarsPage | null> {
		try {
			const response = await fetch('/api/data/driveway', { signal });
			const data = response.ok ? parseDriveway(await response.text()) : null;
			return data && carsPage(data);
		} catch {
			return null;
		}
	}
</script>

{#if line}
	<a class="line hit-44" href="/cars" data-cars-line data-text-role="label"
		>What Marin drives{#if cars}: <span class="num">{pct(cars.electricPct)}</span> electric{/if} →</a
	>
{:else}
	<div class="ix" data-tile="driveway">
		<span class="t" data-text-role="label">What Marin drives</span>
		{#if cars}
			<div class="body">
				<div class="lead">
					<span class="v num" data-headline data-colour-exception="series" data-text-role="value"
						>{pct(cars.electricPct)}</span
					>
					<span class="d" data-text-role="meta">fully electric</span>
					<span class="d num" data-text-role="meta"
						>{num(cars.electric)} of {num(cars.total)} vehicles</span
					>
				</div>
				<ol class="years" aria-label="Fully electric share by year">
					{#each cars.years as y (y.year)}
						<li data-year={y.year} data-text-role="meta">
							<span class="num">{pct(y.parts[0].pct)}</span>
							<svg
								class="col"
								width="100%"
								height={tallest > 0 ? (y.parts[0].pct / tallest) * 48 : 0}
								aria-hidden="true"
							></svg>
							<span class="yr num">{y.year}</span>
						</li>
					{/each}
				</ol>
				<ul class="makes" aria-label="Top makes">
					{#each cars.makes.slice(0, MAKES_SHOWN) as m (m.make)}
						<li data-make={m.make} data-text-role="meta">
							<span>{m.make}</span><span class="num">{num(m.count)}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
		<div class="foot">
			<CardSource
				lines={[{ measured, untimed: cars ? `counted ${day(cars.asOf)}` : undefined }]}
				{now}
			/>
			<a class="more hit-44" href="/cars" data-text-role="label">ZIP codes, makes and years →</a>
		</div>
	</div>
{/if}

<style>
	/* CostCharacter's sub-index tile, three columns wide: it completes the last row of the grid
	   at both its widths (4 columns, then 6). */
	.ix {
		--c: #338ced;
		position: relative;
		grid-column: span 3;
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
		padding: 10px 12px;
		overflow: hidden;
		border: 1px solid var(--border-light);
		border-radius: 8px;
	}
	.ix::before {
		content: '';
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		width: 3px;
		background: var(--c);
	}
	.t {
		color: var(--text-secondary);
		font-weight: 500;
	}
	.num {
		font-variant-numeric: tabular-nums;
	}
	.body {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) minmax(8.5rem, 0.32fr);
		gap: 28px;
		align-items: end;
	}
	.lead {
		align-self: start;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.v {
		color: var(--c);
	}
	.d {
		color: var(--text-primary);
	}
	.years,
	.makes {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.years {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: 10px;
		align-items: end;
	}
	.years li {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		color: var(--text-secondary);
	}
	.col {
		display: block;
		background: var(--c);
		border-radius: 3px 3px 0 0;
	}
	.yr {
		color: var(--text-muted);
	}
	.makes li {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		color: var(--text-secondary);
	}
	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 0 var(--v2-s3);
		margin-top: auto;
	}
	.more,
	.line {
		color: var(--accent);
		text-decoration: none;
	}
	.line {
		display: block;
		margin-top: 4px;
	}
	.more:focus-visible,
	.line:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
