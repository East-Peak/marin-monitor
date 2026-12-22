<script lang="ts">
	import {
		RARE_IDS,
		WASTEWATER_LEVELS,
		type RareRead,
		type WastewaterRead
	} from '$lib/api/marin/wastewater';
	import type { Measured } from '$lib/dashboard/measured';
	import {
		newestWeek,
		pathogenRows,
		rareResults,
		weekName,
		weekStops,
		type PlantLevel
	} from '$lib/dashboard/pathogens';
	import CardSource from './CardSource.svelte';
	import ChartReadout from './ChartReadout.svelte';

	let {
		measured,
		rare,
		now
	}: { measured: Measured<WastewaterRead>; rare: Measured<RareRead>; now: number } = $props();

	const weeks = $derived(measured.kind === 'value' ? measured.value.weeks : []);
	const rows = $derived(pathogenRows(weeks, now));
	const results = $derived(
		rareResults(
			rare.kind === 'value'
				? rare.value.tests
				: rare.kind === 'loading'
					? []
					: RARE_IDS.map((id) => ({ id, samples: null })),
			now
		)
	);
	const newest = $derived(newestWeek(weeks));

	const step = (level: PlantLevel['level']) => (level ? WASTEWATER_LEVELS.indexOf(level) + 1 : 0);
</script>

<article class="card" data-card="pathogens">
	<div class="head">
		<h3 class="title" data-text-role="label">Pathogen Watch · wastewater</h3>
		{#if newest}
			<span class="meta" data-text-role="meta">8 weeks to {weekName(newest)}</span>
		{/if}
	</div>

	{#if results.found.length}
		<div class="rare">
			{#each results.found as hit (hit.id)}
				<p class="hit" data-rare={hit.id} data-text-role="body">
					{hit.label} found in
					<span class="meta">{hit.plants.map((p) => p.text).join(' · ')}</span>
				</p>
			{/each}
			<p class="meta" data-text-role="meta">
				Found means traces in sewage, not a confirmed case.{#if results.found.some((h) => h.id === 'h5')}
					{' '}Bird flu can also come from animals or milk.{/if}
			</p>
		</div>
	{/if}
	{#if rows.length}
		<div class="table">
			{#each rows as row (row.id)}
				<section class="virus" data-virus={row.id}>
					<h4 class="name" data-text-role="body">{row.label}</h4>
					{#each row.plants as p (p.id)}
						<div
							class="plant"
							data-plant={p.id}
							class:old={!p.current}
							class:long={p.text !== p.level}
						>
							<span class="meta" data-text-role="meta">{p.name}</span>
							<span class="level" data-text-role="body">{p.text}</span>
							{#if p.strip.length && newest}
								<div class="weeks">
									<ChartReadout
										label="{row.label}, {p.name}: {p.strip.length} weeks to {weekName(newest)}"
										stops={weekStops(p.strip)}
										plot={{ domain: [0, p.strip.length], left: 0, right: 1, width: 1 }}
									>
										<span class="strip" aria-hidden="true">
											{#each p.strip as w (w.weekEnd)}<i data-step={step(w.level)}></i>{/each}
										</span>
									</ChartReadout>
								</div>
							{/if}
						</div>
					{/each}
					{#if row.plants.some((p) => p.strip.length)}
						{@const axis = row.plants.find((p) => p.strip.length)!.strip}
						<p class="axis meta" data-text-role="meta" aria-hidden="true">
							<span>{weekName(axis[0].weekEnd)}</span>
							<span>{weekName(axis[axis.length - 1].weekEnd)}</span>
						</p>
					{/if}
				</section>
			{/each}
		</div>
		<p class="key" data-text-role="meta" aria-hidden="true">
			<span class="says">Each block is one week</span>
			{#each WASTEWATER_LEVELS as level, i (level)}
				<span><i data-step={i + 1}></i>{level}</span>
			{/each}
		</p>
	{:else if measured.kind === 'loading'}
		<p class="meta" data-text-role="body">Loading wastewater levels…</p>
	{:else}
		<p class="meta" data-text-role="body">Wastewater levels unavailable</p>
	{/if}
	{#if rows.length || results.quiet.length}
		<div class="notes meta" data-text-role="meta">
			{#if results.quiet.length}<p data-rare-quiet>{results.quiet.join(' ')}</p>{/if}
			{#if rows.length}
				<p>
					High is against each plant's own quiet periods. It isn't a count of sick people.
					<span class="says"
						>Las Gallinas, Sausalito–Marin City and Mill Valley have no current data.</span
					>
				</p>
			{/if}
		</div>
	{/if}
	<CardSource lines={[{ measured, verb: 'checked' }]} {now} />
</article>

<style>
	.card {
		container: pathogens / inline-size;
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
		padding: 12px 14px;
		border: 1px solid var(--border-light);
		border-radius: 8px;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
	}
	.title,
	.name {
		margin: 0;
		font-weight: 400;
	}
	.title,
	.meta,
	.key,
	.old .level {
		margin: 0;
		color: var(--text-muted);
	}
	.rare {
		display: grid;
		gap: 4px;
		padding-left: 10px;
		border-left: 4px solid #fbbf24;
	}
	.hit {
		margin: 0;
	}
	.table {
		display: grid;
		gap: 14px 24px;
	}
	.virus {
		display: grid;
		align-content: start;
		gap: 8px;
		min-width: 0;
	}
	.plant {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 3px 10px;
	}
	.level {
		text-align: right;
	}
	.weeks {
		order: 1;
		grid-column: 1 / -1;
		min-width: 0;
	}
	/* The padding is the target: a finger or a mouse needn't land on the block itself. */
	.strip {
		padding: 4px 0;
		display: grid;
		grid-template-columns: repeat(8, minmax(0, 1fr));
		gap: 2px;
	}
	.strip i {
		height: 12px;
		border-radius: 2px;
	}
	/* One hue, five steps: a scale of amount, not a traffic light. Blank weeks are outlined. */
	i {
		--step-color: #a78bfa;
		background: color-mix(in srgb, var(--step-color) var(--mix, 0%), transparent);
	}
	i[data-step='0'] {
		border: 1px dashed var(--border-light);
	}
	i[data-step='1'] {
		--mix: 14%;
	}
	i[data-step='2'] {
		--mix: 30%;
	}
	i[data-step='3'] {
		--mix: 50%;
	}
	i[data-step='4'] {
		--mix: 75%;
	}
	i[data-step='5'] {
		--mix: 100%;
	}
	.old .strip {
		opacity: 0.5;
	}
	.axis {
		display: flex;
		justify-content: space-between;
		margin-top: -6px;
	}
	.notes {
		display: grid;
		gap: 4px;
	}
	.notes p {
		margin: 0;
	}
	.key {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 12px;
	}
	.key span {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.key i {
		width: 14px;
		height: 10px;
		border-radius: 2px;
	}
	/* Phone: one line per plant, the virus named once beside them. A dated level needs its own
	   line, and so does every plant once enlarged text no longer fits one (rem, so it scales). */
	@media (max-width: 767px) {
		.card {
			gap: 9px;
		}
		@container pathogens (min-width: 18rem) {
			.table {
				gap: 8px;
			}
			.virus {
				grid-template-columns: 3.4rem minmax(0, 1fr);
				gap: 2px 8px;
			}
			.name {
				grid-row: 1 / span 2;
			}
			.plant {
				grid-column: 2;
				align-items: center;
			}
			.plant:not(.long) {
				grid-template-columns: 5.6rem minmax(0, 1fr) 4.6rem;
			}
			.plant:not(.long) .weeks {
				order: 0;
				grid-column: 2;
				grid-row: 1;
			}
			.plant:not(.long) .level {
				grid-column: 3;
			}
			/* The strip is narrower than its words: they hang from the card's right edge instead. */
			.plant:not(.long) .weeks :global([data-readout]) {
				left: auto !important;
				right: calc(-4.6rem - 10px);
				max-width: none;
			}
			.axis,
			.key .says,
			.notes .says {
				display: none;
			}
			.key {
				justify-content: space-between;
				gap: 2px 6px;
			}
		}
	}
	@media (min-width: 768px) {
		.table {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
</style>
