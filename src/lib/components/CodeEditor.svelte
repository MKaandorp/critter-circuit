<script lang="ts">
	import { highlight } from '../highlight.ts';

	let {
		value = $bindable(''),
		errorLine = null,
		label,
		testid,
		onrun,
		onpastetext
	}: {
		value: string;
		errorLine?: number | null;
		label: string;
		testid: string;
		onrun?: () => void;
		/** Return true if the pasted text was handled. */
		onpastetext?: (text: string) => boolean;
	} = $props();

	let pre = $state<HTMLPreElement>();
	let gutter = $state<HTMLDivElement>();
	const html = $derived(highlight(value));
	const lines = $derived(value.split('\n').length);

	function syncScroll(e: Event) {
		const t = e.currentTarget as HTMLTextAreaElement;
		if (pre) {
			pre.scrollTop = t.scrollTop;
			pre.scrollLeft = t.scrollLeft;
		}
		if (gutter) gutter.scrollTop = t.scrollTop;
	}

	function onkeydown(e: KeyboardEvent) {
		const t = e.currentTarget as HTMLTextAreaElement;
		if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
			e.preventDefault();
			onrun?.();
			return;
		}
		if (e.key === 'Tab') {
			e.preventDefault();
			const { selectionStart: s, selectionEnd: end } = t;
			value = value.slice(0, s) + '  ' + value.slice(end);
			requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
		}
	}
</script>

<div class="editor">
	<div class="gutter" bind:this={gutter} aria-hidden="true">
		{#each { length: lines }, i (i)}
			<div class={{ err: errorLine === i + 1 }}>{i + 1}</div>
		{/each}
	</div>
	<div class="code">
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- highlight() escapes all source text -->
		<pre bind:this={pre} aria-hidden="true">{@html html}</pre>
		<textarea
			bind:value
			spellcheck="false"
			autocomplete="off"
			autocapitalize="off"
			aria-label={label}
			data-testid={testid}
			onpaste={(e) => {
				if (onpastetext?.(e.clipboardData?.getData('text') ?? '')) e.preventDefault();
			}}
			onscroll={syncScroll}
			{onkeydown}></textarea>
	</div>
</div>

<style>
	.editor {
		display: flex;
		height: 100%;
		min-height: 0;
		background: #2b2540;
		border-radius: 16px;
		overflow: hidden;
		font-family: ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace;
		font-size: 12.5px;
		line-height: 1.55;
	}
	.gutter {
		padding: 12px 8px 12px 12px;
		color: #6f6890;
		text-align: right;
		user-select: none;
		overflow: hidden;
		min-width: 2.6em;
	}
	.gutter .err {
		color: #ff7a9a;
		font-weight: 700;
	}
	.code {
		position: relative;
		flex: 1;
		min-width: 0;
	}
	pre,
	textarea {
		position: absolute;
		inset: 0;
		margin: 0;
		padding: 12px 14px 12px 4px;
		font: inherit;
		line-height: inherit;
		white-space: pre;
		overflow: auto;
		tab-size: 2;
		border: 0;
	}
	pre {
		color: #e9e4ff;
		pointer-events: none;
		overflow: hidden;
	}
	textarea {
		background: transparent;
		color: transparent;
		caret-color: #ffd27a;
		resize: none;
		outline: none;
	}
	textarea::selection {
		background: rgb(255 210 122 / 0.28);
	}
	pre :global(.tk-c) {
		color: #8d86ad;
		font-style: italic;
	}
	pre :global(.tk-s) {
		color: #a8e6a1;
	}
	pre :global(.tk-n) {
		color: #ffb36b;
	}
	pre :global(.tk-k) {
		color: #ff8fb8;
	}
	pre :global(.tk-b) {
		color: #8fd6ff;
	}
	pre :global(.tk-f) {
		color: #ffd27a;
	}
	pre :global(.tk-p) {
		color: #c9c2ea;
	}
</style>
