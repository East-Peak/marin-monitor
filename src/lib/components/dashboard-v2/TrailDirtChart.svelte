<!-- Trail dirt's burn-down: both kinds of trail sinking from mud through hero to firm. The words
     are HTML, not SVG text, so they keep their size at any width. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { PACIFIC } from '$lib/dashboard/pacific-time';
	import type { TrailDirt } from '$lib/dashboard/trail-dirt';

	let { dirt, wrap }: { dirt: TrailDirt; wrap?: Snippet<[Snippet]> } = $props();

	const DAY = new Intl.DateTimeFormat('en-US', { timeZone: PACIFIC, weekday: 'short' });
	const DAY_MS = 86_400_000;
	const from = $derived(dirt.points[0].atMs);
	const span = $derived(dirt.points[dirt.points.length - 1].atMs - from);
	const x = (ms: number) => ((ms - from) / span) * 100;
	const nowX = $derived(x(dirt.nowMs));
	const path = (kind: 'quick' | 'slow', ahead: boolean) =>
		dirt.points
			.filter((p) => (ahead ? p.atMs >= dirt.nowMs : p.atMs <= dirt.nowMs))
			.map(
				(p, i) =>
					`${i ? 'L' : 'M'}${x(p.atMs).toFixed(2)} ${(100 - (p[kind].level / 3) * 100).toFixed(2)}`
			)
			.join('');
	/** The same hour each day either side of now; the first and last stay clear of the edges. */
	const days = $derived(
		Array.from({ length: 11 }, (_, i) => i - 5)
			.map((d) => ({ d, atMs: dirt.nowMs + d * DAY_MS }))
			.filter(({ atMs }) => atMs > from && atMs < from + span)
	);
</script>

{#snippet plot()}
	<div class="plot" data-trail-chart>
		<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
			<rect class="muddy" x="0" y="0" width="100" height="33" />
			<rect class="hero" x="0" y="33.6" width="100" height="32.8" />
			<rect class="firm" x="0" y="67" width="100" height="33" />
			<line class="now" x1={nowX} x2={nowX} y1="0" y2="100" />
			{#each ['slow', 'quick'] as const as kind (kind)}
				<path class={kind} d={path(kind, false)} />
				<path class="{kind} ahead" d={path(kind, true)} />
			{/each}
		</svg>
	</div>
{/snippet}

<div class="chart">
	<div class="bands" data-text-role="meta" aria-hidden="true">
		<span>Muddy</span><span class="good">Hero</span><span>Firm</span>
	</div>
	{#if wrap}{@render wrap(plot)}{:else}{@render plot()}{/if}
	<div class="days" data-text-role="meta" aria-hidden="true">
		{#each days as { d, atMs } (d)}
			<span class:today={d === 0} class:odd={d % 2 !== 0} style:left="{x(atMs)}%"
				>{d === 0 ? 'Now' : DAY.format(atMs)}</span
			>
		{/each}
	</div>
</div>

<style>
	.chart {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 4px 10px;
		min-width: 0;
		color: var(--text-muted);
	}
	.bands {
		display: grid;
		grid-template-rows: repeat(3, 1fr);
		align-items: center;
	}
	.good {
		color: var(--trail-hero);
		font-weight: 600;
	}
	.plot {
		height: var(--trail-chart-h, 120px);
	}
	svg {
		display: block;
		width: 100%;
		height: 100%;
		border-radius: 4px;
		overflow: hidden;
	}
	.muddy {
		fill: #b45309;
		opacity: 0.16;
	}
	.hero {
		fill: #10b981;
		opacity: 0.28;
	}
	.firm {
		fill: #64748b;
		opacity: 0.14;
	}
	path {
		fill: none;
		stroke-width: 2.2px;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
	.quick {
		stroke: var(--trail-quick);
	}
	.slow {
		stroke: var(--trail-slow);
	}
	.ahead {
		stroke-dasharray: 3 4;
	}
	.now {
		stroke: var(--text-muted);
		stroke-width: 1px;
		vector-effect: non-scaling-stroke;
	}
	.days {
		grid-column: 2;
		position: relative;
		height: 1.45em;
	}
	.days span {
		position: absolute;
		transform: translateX(-50%);
	}
	.today {
		color: var(--text-primary);
		font-weight: 600;
	}
	@media (max-width: 767px) {
		.odd {
			display: none;
		}
	}
</style>
