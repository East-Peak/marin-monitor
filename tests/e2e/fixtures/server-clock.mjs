/**
 * Preloaded into the seeded Lifestyle server (playwright.config.ts): its clock starts at
 * E2E_SERVER_NOW and runs on. The server judges offers and comparisons against the date, so
 * without this the seed's own specs change at every offer's end.
 */
const start = Date.parse(process.env.E2E_SERVER_NOW ?? '');
if (Number.isFinite(start)) {
	const Real = Date;
	const shift = start - Real.now();
	globalThis.Date = class extends Real {
		constructor(...args) {
			super(...(args.length ? args : [Real.now() + shift]));
		}
		static now() {
			return Real.now() + shift;
		}
	};
}
