<!-- The dashboard's <head>: title, description and link-preview tags. Every URL of `/`, a stale
     `?layout=` link included, names the root as its canonical page. -->
<script lang="ts">
	import ShareTags from '$lib/components/common/ShareTags.svelte';

	const DESCRIPTION =
		'Everything happening in Marin County — news, weather, tides, traffic, and the occasional coyote sighting.';
	const CANONICAL_URL = 'https://marinmonitor.com/';
</script>

<ShareTags title="Marin Monitor" path="/" description={DESCRIPTION} />

<svelte:head>
	<title>Marin Monitor</title>
	<meta name="description" content={DESCRIPTION} />
	<link rel="canonical" href={CANONICAL_URL} />
</svelte:head>
