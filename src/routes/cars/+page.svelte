<!-- /cars: what Marin drives, from the DMV's yearly count by ZIP code. -->
<script lang="ts">
	import '$lib/components/dashboard-v2/v2-tokens.css';
	import ShareTags from '$lib/components/common/ShareTags.svelte';
	import { DMV_PACKAGE_ID, FUEL_TYPE_LABELS } from '$lib/config/driveway';
	import type { PageData } from './$types';

	const TITLE = 'Cars · What Marin drives · Marin Monitor';
	const SOURCE = `https://data.ca.gov/dataset/${DMV_PACKAGE_ID}`;

	let { data }: { data: PageData } = $props();
	const cars = $derived(data.cars);
	/** The releases count at the turn of the year; one that didn't says when it was. */
	const offDates = $derived(cars?.years.filter((y) => !/-(12-31|01-01)$/.test(y.asOf)) ?? []);

	const num = (n: number) => n.toLocaleString('en-US');
	const pct = (n: number) => `${n.toFixed(1)}%`;
	const day = (iso: string) =>
		new Date(iso).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC'
		});
</script>

<ShareTags
	title={TITLE}
	path="/cars"
	description="Every vehicle registered in Marin County: electric share by year and ZIP code, top makes and model years."
/>

<svelte:head>
	<title>{TITLE}</title>
</svelte:head>

{#snippet bar(width: number)}
	<span class="track" aria-hidden="true"><svg class="fill" width="{width}%" height="12"></svg></span
	>
{/snippet}

<div class="dash-v2 cars-page" data-layout="cars">
	<main class="wrap">
		<nav class="crumb" aria-label="Breadcrumb" data-text-role="meta">
			<a class="hit-44" href="/">Marin Monitor</a> › Cars
			<a class="hit-44 aside" href="/cost">Cost</a>
		</nav>

		<h1 data-text-role="section-title">What Marin drives</h1>

		{#if cars}
			<dl class="totals">
				<div>
					<dt data-text-role="label">Registered vehicles</dt>
					<dd class="num" data-text-role="headline">{num(cars.total)}</dd>
				</div>
				<div>
					<dt data-text-role="label">Fully electric</dt>
					<dd class="num" data-text-role="headline">{pct(cars.electricPct)}</dd>
					<dd class="muted num" data-text-role="meta">{num(cars.electric)} vehicles</dd>
				</div>
			</dl>

			<section aria-labelledby="years-title">
				<h2 id="years-title" data-text-role="section-title">Electric and hybrid share by year</h2>
				<ul class="legend" data-legend data-text-role="meta">
					{#each cars.years[0].parts as p (p.key)}
						<li><i class="sw" data-fuel={p.key}></i>{FUEL_TYPE_LABELS[p.key]}</li>
					{/each}
				</ul>
				<div class="rows years">
					<p class="row muted" data-text-role="meta">
						<span></span><span></span><span class="val">electric</span>
					</p>
					{#each cars.years as y (y.year)}
						<p class="row" data-year={y.year} data-text-role="label">
							<span class="name num">{y.year}</span>
							<span class="track stack" aria-hidden="true">
								{#each y.parts as p (p.key)}
									<svg class="fill" data-fuel={p.key} width="{p.width}%" height="12"></svg>
								{/each}
							</span>
							<span class="val num">{pct(y.parts[0].pct)}</span>
						</p>
					{/each}
				</div>
				<details>
					<summary data-text-role="label">Numbers by year</summary>
					<!-- Safari gives a scrolling box no keyboard stop of its own. -->
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<div class="scroll" role="region" aria-label="Numbers by year" tabindex="0">
						<table data-text-role="label">
							<thead>
								<tr>
									<th scope="col">Year</th>
									<th scope="col">Vehicles</th>
									<th scope="col">Electric</th>
									{#each cars.years[0].parts as p (p.key)}
										<th scope="col">{FUEL_TYPE_LABELS[p.key]} %</th>
									{/each}
								</tr>
							</thead>
							<tbody>
								{#each cars.years as y (y.year)}
									<tr>
										<th scope="row">{y.year}</th>
										<td>{num(y.total)}</td>
										<td>{num(y.electric)}</td>
										{#each y.parts as p (p.key)}<td>{pct(p.pct)}</td>{/each}
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				</details>
				{#each offDates as y (y.year)}
					<p class="muted" data-text-role="meta">
						The {y.year} count was taken {day(y.asOf)}.
					</p>
				{/each}
			</section>

			<section aria-labelledby="zips-title">
				<h2 id="zips-title" data-text-role="section-title">Electric share by ZIP code</h2>
				<div class="rows wide">
					{#each cars.zips as z (z.zip)}
						<p class="row" data-zip={z.zip} data-text-role="label">
							<span class="name"
								>{z.place} <span class="muted num" data-text-role="meta">{z.zip}</span></span
							>
							{@render bar(z.width)}
							<span class="val num">{pct(z.pct)}</span>
						</p>
					{/each}
				</div>
				<p class="muted" data-text-role="meta">ZIP codes with 1,000 vehicles or more.</p>
			</section>

			<div class="pair">
				<section aria-labelledby="makes-title">
					<h2 id="makes-title" data-text-role="section-title">Top makes</h2>
					<div class="rows">
						{#each cars.makes as m (m.make)}
							<p class="row" data-make={m.make} data-text-role="label">
								<span class="name">{m.make}</span>
								{@render bar(m.width)}
								<span class="val num">{num(m.count)}</span>
							</p>
						{/each}
					</div>
					<p class="muted" data-text-role="meta">
						Not counted here: {num(cars.hiddenMakes)} vehicles whose make the DMV hides for privacy or
						doesn’t know.
					</p>
				</section>

				<section aria-labelledby="ages-title">
					<h2 id="ages-title" data-text-role="section-title">Model years</h2>
					<div class="rows">
						{#each cars.ages as a (a.label)}
							<p class="row" data-age={a.label} data-text-role="label">
								<span class="name num">{a.label}</span>
								{@render bar(a.width)}
								<span class="val num">{pct(a.pct)}</span>
							</p>
						{/each}
					</div>
				</section>
			</div>

			<p class="muted" data-text-role="meta">
				<a href={SOURCE} target="_blank" rel="noopener noreferrer"
					>California DMV, vehicles by fuel type and ZIP code</a
				>, counted {day(cars.asOf)}. Published once a year, by ZIP code; 94952, mostly Petaluma,
				reaches into Marin and is left out.
			</p>
		{:else}
			<p data-text-role="body" data-unavailable>The DMV’s count can’t be read right now.</p>
		{/if}
	</main>
</div>

<style>
	.cars-page {
		/* Checked for color-blind separation and contrast on this page's own background. */
		--electric: #338ced;
		--plug-in: #e76624;
		--hybrid: #00a888;
		min-height: 100vh;
		background: var(--bg);
		color: var(--text-primary);
		padding: 20px max(16px, env(safe-area-inset-right, 0px)) 48px
			max(16px, env(safe-area-inset-left, 0px));
	}
	:global(html[data-theme='light']) .cars-page {
		--electric: #257de0;
		--plug-in: #f47230;
		--hybrid: #00b894;
	}
	.wrap {
		max-width: 1080px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 28px;
	}
	h1,
	h2,
	p,
	dl,
	dd {
		margin: 0;
	}
	h2 {
		font-weight: 500;
	}
	section {
		display: flex;
		flex-direction: column;
		gap: var(--v2-s3);
		min-width: 0;
	}
	.num {
		font-variant-numeric: tabular-nums;
	}
	.muted,
	.crumb,
	dt {
		color: var(--text-muted);
		font-weight: 400;
	}
	a {
		color: var(--accent);
		text-decoration: none;
	}
	a:focus-visible,
	summary:focus-visible,
	.scroll:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.aside {
		margin-left: 12px;
	}
	.totals {
		display: flex;
		flex-wrap: wrap;
		gap: var(--v2-s4) 48px;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 16px;
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--text-secondary);
	}
	.legend li {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.sw {
		width: 10px;
		height: 10px;
		border-radius: 2px;
	}
	.sw,
	.fill {
		background: var(--electric);
	}
	[data-fuel='plug-in-hybrid'] {
		background: var(--plug-in);
	}
	[data-fuel='hybrid'] {
		background: var(--hybrid);
	}

	/* A row: its name, its bar, its value. A bar is an empty svg because its width is then an
	   attribute: `style:` would split a chunk the home page shares and cost it 220 B. */
	.rows {
		--name: 7.5rem;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.rows.years {
		--name: 2.75rem;
	}
	.rows.wide {
		--name: 14rem;
	}
	.row {
		display: grid;
		grid-template-columns: var(--name) minmax(0, 1fr) 3.75rem;
		gap: var(--v2-s3);
		align-items: center;
	}
	.name {
		color: var(--text-secondary);
	}
	.val {
		text-align: right;
	}
	.track {
		display: flex;
		gap: 2px;
		height: 12px;
	}
	.fill {
		display: block;
		border-radius: 0 4px 4px 0;
	}
	.stack .fill:not(:last-child) {
		border-radius: 0;
	}
	.pair {
		display: grid;
		gap: 28px 48px;
		grid-template-columns: minmax(0, 1fr);
	}
	@media (min-width: 768px) {
		.pair {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 639px) {
		.rows.wide {
			--name: 10.5rem;
		}
		.rows.wide .name .muted {
			display: block;
		}
	}

	summary {
		width: fit-content;
		color: var(--text-secondary);
		cursor: pointer;
	}
	.scroll {
		overflow-x: auto;
	}
	table {
		margin-top: var(--v2-s2);
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}
	th,
	td {
		padding: 4px 16px 4px 0;
		border-bottom: 1px solid var(--border);
		color: var(--text-secondary);
		font-weight: 400;
		text-align: right;
		white-space: nowrap;
	}
	th:first-child {
		text-align: left;
	}
	@media (pointer: coarse) {
		summary {
			min-height: 44px;
			align-content: center;
		}
	}
</style>
