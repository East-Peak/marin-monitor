const originalEmitWarning = process.emitWarning.bind(process);

process.emitWarning = ((warning: string | Error, ...args: unknown[]) => {
	const message =
		typeof warning === 'string' ? warning : warning instanceof Error ? warning.message : '';

	if (message.includes('--localstorage-file')) {
		return;
	}

	return originalEmitWarning(
		warning as Parameters<typeof process.emitWarning>[0],
		...(args as Parameters<typeof process.emitWarning> extends [unknown, ...infer Rest]
			? Rest
			: never)
	);
}) as typeof process.emitWarning;

// bind:clientWidth needs a ResizeObserver; jsdom has none (every supported browser does).
globalThis.ResizeObserver ??= class {
	observe() {}
	unobserve() {}
	disconnect() {}
} as unknown as typeof ResizeObserver;

// The runtime public env exists only in a served app; with no PostHog key, analytics is off.
vi.mock('$env/dynamic/public', () => ({ env: {} }));
