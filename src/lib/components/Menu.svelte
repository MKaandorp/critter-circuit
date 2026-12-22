<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		label,
		title,
		wide = false,
		align = 'right',
		up = false,
		children
	}: {
		label: string;
		title?: string;
		wide?: boolean;
		align?: 'left' | 'right';
		up?: boolean;
		children: Snippet<[close: () => void]>;
	} = $props();

	let open = $state(false);
	let root = $state<HTMLDivElement>();
	let button = $state<HTMLButtonElement>();
	const close = () => {
		open = false;
	};
</script>

<svelte:window
	onpointerdown={(e: PointerEvent) => {
		if (open && !root?.contains(e.target as Node)) close();
	}}
	onkeydown={(e: KeyboardEvent) => {
		if (open && e.key === 'Escape') {
			close();
			button?.focus();
		}
	}}
/>

<div class="menu" bind:this={root}>
	<button
		type="button"
		bind:this={button}
		{title}
		aria-expanded={open}
		onclick={() => (open = !open)}
	>
		{label} <span aria-hidden="true">▾</span>
	</button>
	{#if open}
		<div class={['panel', align, { wide, up }]}>{@render children(close)}</div>
	{/if}
</div>

<style>
	.menu {
		position: relative;
	}
	.menu > button span {
		opacity: 0.5;
		font-size: 0.8em;
	}
	.panel {
		position: absolute;
		top: calc(100% + 6px);
		z-index: 20;
		width: 270px;
		box-sizing: border-box;
		max-height: 70vh;
		overflow: auto;
		background: white;
		border-radius: 14px;
		padding: 8px;
		box-shadow:
			0 10px 34px rgb(45 38 64 / 0.22),
			0 0 0 1px rgb(45 38 64 / 0.06);
	}
	.panel.wide {
		width: 350px;
	}
	.panel.up {
		top: auto;
		bottom: calc(100% + 6px);
	}
	.panel.right {
		right: 0;
	}
	.panel.left {
		left: 0;
	}
	.panel :global(.item) {
		display: block;
		width: 100%;
		text-align: left;
		background: none;
		box-shadow: none;
		padding: 8px 10px;
	}
	.panel :global(.item small) {
		display: block;
		font-weight: 400;
		opacity: 0.65;
		margin-top: 1px;
	}
	.panel :global(h4) {
		margin: 8px 10px 2px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.07em;
		opacity: 0.55;
	}
	.panel :global(p) {
		margin: 6px 10px;
		font-size: 13px;
		line-height: 1.45;
	}
	@media (max-width: 900px) {
		.panel,
		.panel.wide {
			position: fixed;
			inset: auto 10px 10px 10px;
			width: auto;
		}
	}
</style>
