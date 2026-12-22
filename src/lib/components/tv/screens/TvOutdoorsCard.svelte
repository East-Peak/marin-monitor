<script lang="ts">
	import TrailDirtChart from '$lib/components/dashboard-v2/TrailDirtChart.svelte';
	import type { TrailDirt } from '$lib/dashboard/trail-dirt';

	interface Props {
		surf: Array<{ name: string; height: string; conditions: string }>;
		dirt: TrailDirt | null;
		streams: Array<{
			name: string;
			cfs: number;
			trend: 'rising' | 'falling' | 'stable';
			gageHeight?: number | null;
		}>;
	}
	let { surf, dirt, streams }: Props = $props();

	function trendArrow(trend: 'rising' | 'falling' | 'stable'): string {
		if (trend === 'rising') return '\u2191';
		if (trend === 'falling') return '\u2193';
		return '\u2192';
	}

	function trendColor(trend: 'rising' | 'falling' | 'stable'): string {
		if (trend === 'rising') return '#f59e0b';
		if (trend === 'falling') return '#3b82f6';
		return '#6b7280';
	}

	/** Flow level color based on CFS */
	function flowColor(cfs: number): string {
		if (cfs < 5) return '#22c55e';
		if (cfs < 50) return '#3b82f6';
		if (cfs < 200) return '#f59e0b';
		return '#ef4444';
	}

	/** Bar width (0-100%) based on CFS, log-scale */
	function flowBarPct(cfs: number): number {
		if (cfs <= 0) return 2;
		const pct = (Math.log10(cfs) / 3) * 100;
		return Math.max(2, Math.min(100, pct));
	}

	const KINDS = [
		{ id: 'quick', name: 'Quick to dry', where: 'sunny, gravelly', bar: '#fbbf24' },
		{ id: 'slow', name: 'Slow to dry', where: 'shady, loamy', bar: '#c4b5fd' }
	] as const;
	const STATE_COLOR = {
		Hero: '#6ee7b7',
		Muddy: '#fb923c',
		Raining: '#38bdf8',
		Firm: '#e4e4e7',
		Dusty: '#e7d3a8'
	} as const;
</script>

<div class="h-full flex flex-col overflow-hidden px-6 py-3">
	<h2 class="text-base font-semibold text-gray-100 mb-2 shrink-0">Outdoors</h2>

	<div class="flex-1 grid grid-cols-2 gap-3 min-h-0">
		<!-- LEFT COLUMN: Trail dirt -->
		<div
			class="bg-gray-800/60 rounded-lg border border-gray-700/50 flex flex-col gap-4 overflow-hidden px-5 py-4"
			data-tv-trails
		>
			<div class="flex items-baseline justify-between gap-4">
				<span class="text-lg font-semibold text-zinc-300">Trail dirt, estimated</span>
				{#if dirt}<span class="text-base text-zinc-400">{dirt.rain}</span>{/if}
			</div>
			{#if dirt}
				<div class="grid grid-cols-2 gap-5">
					{#each KINDS as k (k.id)}
						<div class="border-l-4 pl-4 min-w-0" style:border-color={k.bar} data-kind={k.id}>
							<div class="text-base text-zinc-400">{k.name}</div>
							<div
								class="text-5xl font-bold leading-tight"
								style:color={STATE_COLOR[dirt[k.id].state]}
								data-state
							>
								{dirt[k.id].state}
							</div>
							<div class="text-xl text-zinc-200">{dirt[k.id].note}</div>
							<div class="text-base text-zinc-500">{k.where}</div>
						</div>
					{/each}
				</div>
				<div class="chart flex-1 min-h-0 text-base"><TrailDirtChart {dirt} /></div>
				<p class="text-base text-zinc-500 shrink-0">
					Estimated from rain and drying, not a trail report. Leaving a mark? Turn around.
				</p>
			{:else}
				<div class="flex-1 flex items-center justify-center">
					<p class="text-xl text-zinc-500">Trail dirt unavailable</p>
				</div>
			{/if}
		</div>

		<!-- RIGHT COLUMN: Streams + Surf note -->
		<div class="bg-gray-800/60 rounded-lg border border-gray-700/50 flex flex-col overflow-hidden">
			<!-- Header -->
			<div class="px-3 pt-3 pb-2 border-b border-gray-700/40">
				<div class="flex items-baseline justify-between">
					<span class="text-[10px] font-semibold uppercase tracking-wider text-zinc-400"
						>Stream Gauges</span
					>
					<span class="text-[10px] text-zinc-500">USGS</span>
				</div>
			</div>

			<!-- Stream gauges -->
			<div class="flex-1 px-3 py-2 overflow-hidden">
				{#each streams.slice(0, 6) as gauge}
					<div class="mb-2">
						<div class="flex items-baseline justify-between mb-0.5">
							<span class="text-xs text-zinc-200 truncate">{gauge.name}</span>
							<div class="flex items-center gap-1.5 shrink-0">
								<span class="text-sm font-bold tabular-nums text-white">
									{gauge.cfs.toFixed(0)}
								</span>
								<span class="text-[9px] text-zinc-500">cfs</span>
								{#if gauge.gageHeight != null}
									<span class="text-[10px] text-zinc-500 tabular-nums">
										{gauge.gageHeight.toFixed(2)}ft
									</span>
								{/if}
								<span class="text-xs font-bold" style="color: {trendColor(gauge.trend)}">
									{trendArrow(gauge.trend)}
								</span>
							</div>
						</div>
						<!-- Flow bar -->
						<div class="w-full h-2 rounded-full bg-zinc-700/30 overflow-hidden">
							<div
								class="h-full rounded-full transition-all"
								style="width: {flowBarPct(gauge.cfs)}%; background: {flowColor(
									gauge.cfs
								)}; opacity: 0.7;"
							></div>
						</div>
					</div>
				{/each}
				{#if streams.length === 0}
					<p class="text-xs text-zinc-600 text-center py-4">No stream data available</p>
				{/if}
			</div>

			<!-- Surf footer note -->
			<div class="px-3 py-2 border-t border-gray-700/40">
				{#if surf.length > 0}
					<div class="text-[9px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
						Surf Report
					</div>
					{#each surf.slice(0, 2) as spot}
						<div class="flex items-center justify-between py-0.5">
							<span class="text-xs text-zinc-300">{spot.name}</span>
							<div class="flex items-center gap-1">
								<span class="text-xs font-bold tabular-nums text-white">{spot.height}</span>
								<span class="text-[9px] text-zinc-500">{spot.conditions}</span>
							</div>
						</div>
					{/each}
				{:else}
					<div class="flex items-center gap-2">
						<svg
							width="16"
							height="16"
							viewBox="0 0 24 24"
							fill="none"
							stroke="#0ea5e9"
							stroke-width="1.5"
							class="shrink-0"
						>
							<path
								d="M2 12c1.5-2 3.5-3 5.5-3s3.5 1 5 3c1.5 2 3.5 3 5.5 3s4-1 4-3"
								stroke-linecap="round"
							/>
						</svg>
						<span class="text-[10px] text-zinc-500"
							>Surf report: Surfline integration in development</span
						>
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>

<style>
	.chart {
		--trail-quick: #fbbf24;
		--trail-slow: #c4b5fd;
		--trail-hero: #6ee7b7;
		/* The rest of the panel, on any TV. */
		--trail-chart-h: max(160px, calc(100vh - 480px));
	}
</style>
