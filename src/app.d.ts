import type { ViewerMark } from '$lib/dashboard/cam-viewer-url';

declare global {
	/** Set at build by vite.config.ts, for analytics events. */
	const __ANALYTICS_ENV__: 'production' | 'preview' | 'local';
	const __ANALYTICS_RELEASE__: string;

	namespace App {
		/** Shallow-routing state (`pushState`): the camera viewer's mark (CAMVIEW1). */
		interface PageState {
			camViewer?: ViewerMark;
		}
	}
}

export {};
