<!-- The link-preview tags: the large picture card X, iMessage and Slack show for a pasted link.
     The crawlers run no script and want full addresses, so these are plain tags in the head. -->
<script lang="ts">
	const SITE = 'https://marinmonitor.com';
	const IMAGE = `${SITE}/share.jpg?v=1`;
	const DEFAULT_DESCRIPTION =
		'Everything happening in Marin County — news, weather, tides, traffic, and the occasional coyote sighting.';

	interface Props {
		title: string;
		/** The page's own path, e.g. `/cost`. */
		path: string;
		description?: string;
	}

	let { title, path, description = DEFAULT_DESCRIPTION }: Props = $props();
</script>

<svelte:head>
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Marin Monitor" />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={SITE + path} />
	<meta property="og:image" content={IMAGE} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta
		property="og:image:alt"
		content="The Marin Monitor dashboard: weather, tides and advisories for Marin County."
	/>
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={description} />
	<meta name="twitter:image" content={IMAGE} />
</svelte:head>
