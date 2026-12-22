import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

/** What analytics events say about the build (src/lib/analytics). */
const vercelEnv = process.env.VERCEL_ENV;
const analyticsBuild = {
	__ANALYTICS_ENV__: JSON.stringify(
		vercelEnv === 'production' || vercelEnv === 'preview' ? vercelEnv : 'local'
	),
	__ANALYTICS_RELEASE__: JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'unknown')
};

export default defineConfig({
	plugins: [sveltekit()],
	define: analyticsBuild,
	build: {
		// maplibre-gl is already isolated into its own dynamic vendor chunk and
		// legitimately lands above Vite's default 500 kB warning threshold.
		chunkSizeWarningLimit: 900
	}
});
