<script lang="ts">
	import type { UrlSizeReport } from '../../../packages/serialization/index.ts';

	let { sizes }: { sizes: UrlSizeReport | null } = $props();
</script>

{#if sizes}
	<div
		class="meter"
		data-testid="size-meter"
		title="Compressed size of each URL segment and its budget"
	>
		{#each sizes.segments as s (s.name)}
			<div class={['seg', { over: s.remaining < 0 }]}>
				<span class="name">{s.name}</span>
				<span class="bar">
					<span style:width="{Math.min(100, (s.bytes / s.limit) * 100)}%"></span>
				</span>
				<span class="num">{s.bytes}/{s.limit}</span>
			</div>
		{/each}
		<div class="seg total">
			<span class="name">url</span><span class="num">{sizes.urlLength} ch</span>
		</div>
	</div>
{/if}

<style>
	.meter {
		display: flex;
		gap: 10px;
		font-size: 10.5px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		background: white;
		padding: 5px 10px;
		border-radius: 10px;
	}
	.seg {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 54px;
	}
	.name {
		text-transform: uppercase;
		letter-spacing: 0.06em;
		opacity: 0.5;
	}
	.bar {
		height: 4px;
		background: #efe7dc;
		border-radius: 2px;
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: #6cc48a;
	}
	.over .bar span {
		background: #e0446c;
	}
	.over .num {
		color: #e0446c;
	}
	.total {
		min-width: 0;
		justify-content: space-between;
	}
</style>
