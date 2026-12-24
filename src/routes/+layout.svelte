<script lang="ts">
	import { onMount } from 'svelte';
	import { countVisit } from '#lib/analytics.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(countVisit);
</script>

{@render children()}
