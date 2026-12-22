<script lang="ts">
	import { onMount } from 'svelte';
	import { App } from '../lib/app.svelte.ts';
	import ApiReference from '../lib/components/ApiReference.svelte';
	import CodeEditor from '../lib/components/CodeEditor.svelte';
	import MakeWithAi from '../lib/components/MakeWithAi.svelte';
	import Menu from '../lib/components/Menu.svelte';
	import Viewport from '../lib/components/Viewport.svelte';
	import { EXAMPLES } from '../lib/examples.ts';
	import { PART_KINDS, isEncoded, linkCode, readable, type PartKind } from '../lib/parts.ts';

	const app = new App();
	let tab = $state<PartKind>('brain');
	/** Most players let an AI do the work, so that comes first. */
	let view = $state<'ai' | 'code'>('ai');
	const wishes = $state({ course: '', critter: '', brain: '' });
	const pasted = $state({ course: '', critter: '', brain: '' });
	let compareInput = $state('');
	let help = $state<HTMLDialogElement>();

	const names = $derived({
		course: app.world.name,
		critter: app.critter.species,
		brain: app.critter.name
	});
	const TITLES = { course: 'Course', critter: 'Critter', brain: 'Brain' };
	const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–');
	const count = (n: number, thing: string) => `${n || 'no'} ${thing}${n === 1 ? '' : 's'}`;
	const about = $derived({
		course: `${app.duration} s, ${count(app.world.obstacles.length + app.world.ground.gaps.length, 'obstacle')}`,
		critter: `${count(app.creature.bodies.length, 'part')}, ${count(app.creature.joints.filter((j) => j.type === 'hinge').length, 'joint')}`,
		brain: app.best ? `best here ${fmt(app.best.score)} m` : ''
	});
	/** As tall as the text; the styles limit it to the space there is. */
	const editorHeight = $derived.by(() => {
		const text = tab === 'brain' ? app.brain : app.drafts[tab];
		return Math.max(160, text.split('\n').length * 19.4 + 36);
	});
	const size = $derived(app.sizes?.[tab]);

	function choose(kind: PartKind) {
		tab = kind;
	}

	function run() {
		const mistake = app.apply();
		if (!mistake) return;
		choose(mistake);
		view = 'code';
	}

	function copyPart(kind: PartKind, form: 'readable' | 'code') {
		const parts = { course: app.world, critter: app.creature, brain: app.brain };
		const text = form === 'code' ? linkCode(kind, parts[kind]) : readable(kind, parts[kind]);
		void app.copy(text, `${TITLES[kind]} ${form === 'code' ? 'link code' : 'text'}`);
	}

	onMount(() => {
		document.getElementById('boot')?.remove();
		app.loadFromLocation();
		void app.run();
		const onHash = () => {
			const before = app.solutionUrl;
			app.loadFromLocation();
			if (app.solutionUrl !== before) void app.run();
		};
		window.addEventListener('hashchange', onHash);
		return () => window.removeEventListener('hashchange', onHash);
	});

	// Keep the address bar in sync with the brain being edited (debounced).
	$effect(() => {
		void app.brainSeg;
		const t = setTimeout(() => app.writeHash(), 400);
		return () => clearTimeout(t);
	});

	const r = $derived(app.result);
	const errorLine = $derived.by(() => {
		const m = r?.error?.message.match(/brain\.js:(\d+)/);
		return m ? Number(m[1]) : null;
	});
	const speeds = [0.1, 0.25, 0.5, 1, 2, 4];
</script>

<svelte:head>
	<title>{app.critter.title} · Critter Circuit</title>
</svelte:head>

<div class="app">
	<header>
		<div class="brand">
			<svg viewBox="0 0 40 40" width="30" height="30" aria-hidden="true">
				<rect x="5" y="10" width="30" height="18" rx="8" fill="#ff8a5c" />
				<circle cx="15" cy="18" r="5" fill="#fff" /><circle
					cx="16"
					cy="19"
					r="2.4"
					fill="#1d1b26"
				/>
				<circle cx="26" cy="18" r="5" fill="#fff" /><circle
					cx="27"
					cy="20"
					r="2.4"
					fill="#1d1b26"
				/>
				<rect x="9" y="27" width="4" height="9" rx="2" fill="#ffb36b" /><rect
					x="27"
					y="27"
					width="4"
					height="9"
					rx="2"
					fill="#ffb36b"
				/>
			</svg>
			<h1>Critter Circuit</h1>
		</div>
		<div class="top">
			<Menu label="Race" wide>
				<div class="race">
					<p>Paste a link with another brain for this course and critter to race against it.</p>
					<form
						onsubmit={(e) => {
							e.preventDefault();
							void app.compare(compareInput);
						}}
					>
						<input
							bind:value={compareInput}
							placeholder="https://…#/1/…/…/…"
							aria-label="Link to race against"
						/>
						<button class="primary" type="submit">Start race</button>
					</form>
					{#if app.ghost}
						{#if app.ghost.running}
							<p>Simulating ghost…</p>
						{:else if app.ghost.error}
							<div class="banner error">{app.ghost.error}</div>
							{#if app.ghost.error.includes('different challenge')}
								<button onclick={() => app.ghost && app.openUrl(app.ghost.url)}>
									Open that link
								</button>
							{/if}
						{:else if app.ghost.result}
							<div class="versus">
								<div>
									<span>{app.critter.name}</span><strong>{r ? fmt(r.score) : '–'} m</strong>
								</div>
								<div class="g">
									<span>{app.ghostCritter?.name}</span><strong>
										{fmt(app.ghost.result.score)} m
									</strong>
								</div>
							</div>
							<button onclick={() => app.ghost && app.load('brain', app.ghost.brain)}>
								Use this brain
							</button>
							<button onclick={() => (app.ghost = null)}>Remove ghost</button>
						{/if}
					{/if}
				</div>
			</Menu>
			<Menu label="Share">
				{#snippet children(close: () => void)}
					<button
						class="item"
						disabled={app.brainOverLimit}
						data-testid="copy-solution"
						onclick={() => {
							void app.copy(app.solutionUrl, 'Link');
							close();
						}}
					>
						Copy link with this brain
						<small>
							{app.brainOverLimit
								? 'The brain is too big for a link'
								: 'Show others how your critter moves'}
						</small>
					</button>
					<button
						class="item"
						data-testid="copy-challenge"
						onclick={() => {
							void app.copy(app.challengeUrl, 'Challenge link');
							close();
						}}
					>
						Copy link without a brain
						<small>Challenge others to make a better one</small>
					</button>
				{/snippet}
			</Menu>
		</div>
	</header>

	{#if app.loadError}
		<div class="banner error" role="alert">{app.loadError}</div>
	{/if}

	<main>
		<section class="stage">
			<div class="view"><Viewport {app} /></div>
			<div class="controls">
				<button
					class="icon"
					onclick={() => app.togglePlay()}
					disabled={!r?.replay}
					aria-label={app.playing ? 'Pause' : 'Play'}
				>
					{#if app.playing}❚❚{:else}▶{/if}
				</button>
				<input
					class="scrub"
					type="range"
					min="0"
					max={app.duration}
					step="0.001"
					bind:value={app.time}
					oninput={() => (app.playing = false)}
					aria-label="Timeline"
				/>
				<select bind:value={app.speed} aria-label="Playback speed">
					{#each speeds as s (s)}<option value={s}>{s}×</option>{/each}
				</select>
				{#if r && r.status !== 'brain-error'}
					<Menu label="Details" up>
						<div class="stats">
							<div><span>score</span>{fmt(r.score)} m</div>
							<div><span>lateral</span>{fmt(r.lateralDisplacement)} m</div>
							<div><span>avg speed</span>{fmt(r.averageSpeed)} m/s</div>
							<div><span>max speed</span>{fmt(r.maximumSpeed)} m/s</div>
							<div><span>upright</span>{fmt(r.timeUpright * 100, 0)}%</div>
							<div><span>falls</span>{r.falls}</div>
							<div><span>sim time</span>{fmt(r.simulationTimeMs, 0)} ms</div>
						</div>
					</Menu>
				{/if}
				<button
					class="icon"
					onclick={() => app.cameraResetToken++}
					title="Reset the camera (drag the view to look around)"
					aria-label="Reset camera"
				>
					⌖
				</button>
			</div>
		</section>

		<aside>
			{#each PART_KINDS as kind (kind)}
				<section class={['card', kind, { open: tab === kind }]}>
					<h2>
						<button
							class="head"
							aria-expanded={tab === kind}
							onclick={() => choose(tab === kind ? 'brain' : kind)}
							data-testid="tab-{kind}"
						>
							<span class="name">
								<small>{TITLES[kind]}</small>
								{#if kind === 'brain'}<i style:background={app.critter.color}></i>{/if}{names[kind]}
							</span>
							<span class="about">{about[kind]}</span>
							{#if tab !== kind}<span class="action">{kind === 'brain' ? 'Open' : 'Change'}</span>
							{:else if kind !== 'brain'}<span class="action">Close</span>{/if}
						</button>
					</h2>
					{#if tab === kind}{@render editor()}{/if}
				</section>
			{/each}
			{@render footer()}
		</aside>
	</main>

	{#snippet editor()}
		<div class="bar">
			<div class="switch">
				<button aria-pressed={view === 'ai'} onclick={() => (view = 'ai')}>Make with AI</button>
				<button aria-pressed={view === 'code'} onclick={() => (view = 'code')} data-testid="code">
					Code
				</button>
			</div>
			<Menu label="Copy">
				{#snippet children(close: () => void)}
					<button
						class="item"
						onclick={() => {
							copyPart(tab, 'readable');
							close();
						}}
					>
						Readable text
						<small>{tab === 'brain' ? 'JavaScript' : 'JSON'}, to read or edit</small>
					</button>
					<button
						class="item"
						onclick={() => {
							copyPart(tab, 'code');
							close();
						}}
					>
						Link code
						<small>The {tab}'s part of the link</small>
					</button>
				{/snippet}
			</Menu>
		</div>

		{#if view === 'ai'}
			<MakeWithAi
				kind={tab}
				challengeUrl={app.challengeUrl}
				seconds={app.duration}
				bind:wishes={wishes[tab]}
				oncopy={(prompt: string) => app.copy(prompt, 'Prompt')}
			/>
		{:else}
			<div class={['editor-wrap', tab]} style:height="{editorHeight}px">
				{#if tab === 'brain'}
					<CodeEditor
						bind:value={app.brain}
						{errorLine}
						label="Brain"
						testid="brain-editor"
						onrun={run}
						onpastetext={(text: string) => isEncoded(text) && app.paste('brain', text)}
					/>
				{:else}
					{const kind = $derived(tab)}
					{#key kind}
						<CodeEditor
							bind:value={app.drafts[kind]}
							label={TITLES[kind]}
							testid="{kind}-editor"
							onrun={run}
							onpastetext={(text: string) => isEncoded(text) && app.paste(kind, text)}
						/>
					{/key}
				{/if}
			</div>
		{/if}

		<form
			class="load"
			onsubmit={(e) => {
				e.preventDefault();
				if (app.paste(tab, pasted[tab])) pasted[tab] = '';
			}}
		>
			<div class="bar">
				<label for="load">Load {tab}</label>
				<Menu label="Examples" up>
					{#snippet children(close: () => void)}
						{#each EXAMPLES[tab] as example (example.label)}
							<button
								type="button"
								class="item"
								onclick={() => {
									app.load(tab, example.part);
									close();
								}}
							>
								{example.label}<small>{example.about}</small>
							</button>
						{/each}
					{/snippet}
				</Menu>
			</div>
			<div class="bar">
				<input
					id="load"
					bind:value={pasted[tab]}
					placeholder="Paste a link or link code"
					title="From a complete link, only the {tab} is used"
				/>
				<button type="submit" disabled={!pasted[tab].trim()}>Load</button>
			</div>
		</form>

		{#if app.partError?.kind === tab}
			<div class="banner error" role="alert" data-testid="part-error">
				{app.partError.message}
			</div>
		{/if}
		{#if app.simError}
			<div class="banner error" role="alert">{app.simError}</div>
		{/if}
		{#if r?.error}
			<div class="banner error" data-testid="brain-error">
				<strong>
					{r.status === 'brain-error'
						? 'Brain failed to start'
						: `Brain stopped at t=${r.error.t?.toFixed(2)}s`}
				</strong>
				<code>{r.error.message}</code>
				{#if r.status === 'brain-fault'}<em>All commands were 0 from that point on.</em>{/if}
			</div>
		{/if}
		{#if r && r.invalidOutputs > 0}
			<div class="banner warn">
				{r.invalidOutputs} command values were missing, non-numeric, NaN or infinite and were replaced.
			</div>
		{/if}
		{#if r && r.logs.length}
			<details class="logs">
				<summary>console ({r.logs.length})</summary>
				<pre>{r.logs.join('\n')}</pre>
			</details>
		{/if}
	{/snippet}

	{#snippet footer()}
		{#if view === 'code' || app.dirty}
			<div class="bar">
				<button class="primary run" onclick={run} disabled={app.running} data-testid="run">
					{app.running ? 'Simulating…' : app.dirty ? 'Run ⌘⏎' : 'Run again'}
				</button>
				{#if tab === 'brain'}
					{#if app.best && app.best.brain !== app.brain}
						<button onclick={() => app.restoreBest()}>
							Best: {fmt(app.best.score)} m
						</button>
					{/if}
					<button onclick={() => help?.showModal()}>Help</button>
				{/if}
				{#if size && size.bytes > size.limit * 0.75}
					<span class={['bytes', { over: size.bytes > size.limit }]} data-testid="size">
						{size.bytes} / {size.limit} bytes
					</span>
				{/if}
			</div>
		{/if}
	{/snippet}

	<dialog bind:this={help} aria-label="Brain help">
		<button class="close" onclick={() => help?.close()}>Close</button>
		<ApiReference creature={app.creature} world={app.world} />
	</dialog>

	{#if app.toast}<div class="toast">{app.toast}</div>{/if}
</div>

<style>
	:global(html, body) {
		margin: 0;
		height: 100%;
		background: #f6f1ea;
		color: #2d2640;
		font-family:
			ui-rounded,
			'SF Pro Rounded',
			'Nunito',
			system-ui,
			-apple-system,
			sans-serif;
	}
	:global(button, select, input) {
		font: inherit;
	}
	.app {
		height: 100vh;
		display: flex;
		flex-direction: column;
		padding: 12px 16px 16px;
		box-sizing: border-box;
		gap: 10px;
	}
	header {
		display: flex;
		align-items: center;
		gap: 18px;
		flex-wrap: wrap;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	h1 {
		font-size: 21px;
		margin: 0;
		letter-spacing: -0.01em;
	}
	select {
		border: 0;
		background: white;
		border-radius: 10px;
		padding: 6px 10px;
		box-shadow: 0 1px 0 rgb(0 0 0 / 0.06);
	}
	.top {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 8px;
	}
	:global(button) {
		border: 0;
		background: white;
		border-radius: 10px;
		padding: 7px 12px;
		cursor: pointer;
		font-weight: 600;
		box-shadow: 0 1px 0 rgb(0 0 0 / 0.08);
		color: inherit;
	}
	:global(button:hover:not(:disabled)) {
		background: #fff4e8;
	}
	:global(button:disabled) {
		opacity: 0.45;
		cursor: default;
	}
	:global(button.primary) {
		background: #ff8a5c;
		color: white;
	}
	:global(button.primary:hover:not(:disabled)) {
		background: #ff7a48;
	}
	main {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(340px, 31%);
		gap: 14px;
	}
	.stage {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-height: 0;
	}
	.view {
		flex: 1;
		min-height: 0;
	}
	.controls {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.scrub {
		flex: 1;
		min-width: 60px;
		accent-color: #ff8a5c;
	}
	aside {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-height: 0;
	}
	.banner {
		border-radius: 12px;
		padding: 8px 12px;
		font-size: 13px;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.banner.error {
		background: #ffe3ea;
		color: #8a1538;
	}
	.banner.warn {
		background: #fff3cd;
		color: #6b5200;
	}
	.banner code {
		white-space: pre-wrap;
		font-size: 12px;
	}
	.logs pre {
		max-height: 120px;
		overflow: auto;
		background: white;
		border-radius: 10px;
		padding: 8px;
		font-size: 11.5px;
		margin: 4px 0 0;
	}
	.logs summary {
		font-size: 12px;
		font-weight: 700;
		cursor: pointer;
	}
	.race form {
		display: flex;
		gap: 6px;
	}
	.race input,
	.load input {
		flex: 1;
		border: 1px solid #e5dccf;
		border-radius: 10px;
		padding: 7px 10px;
		min-width: 0;
	}
	.race form button {
		margin: 0;
	}
	.versus {
		display: flex;
		gap: 10px;
		margin-top: 12px;
	}
	.versus div {
		flex: 1;
		background: #fff0e6;
		border-radius: 12px;
		padding: 8px 12px;
	}
	.versus .g {
		background: #e6eeff;
	}
	.versus span {
		display: block;
		font-size: 11px;
		text-transform: uppercase;
		opacity: 0.6;
	}
	.versus strong {
		font-size: 22px;
	}
	.toast {
		position: fixed;
		bottom: 22px;
		left: 50%;
		transform: translateX(-50%);
		background: #2d2640;
		color: white;
		padding: 8px 16px;
		border-radius: 999px;
		font-weight: 600;
		font-size: 14px;
	}
	.icon {
		width: 42px;
		text-align: center;
		padding: 7px 0;
	}
	.stats {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
		padding: 6px 10px;
		font-size: 14px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.stats span {
		display: block;
		font-size: 10.5px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		opacity: 0.5;
	}
	.switch {
		display: flex;
		margin-right: auto;
		background: #f6f1ea;
		border-radius: 10px;
		padding: 2px;
	}
	.switch button {
		padding: 5px 10px;
		white-space: nowrap;
	}
	.card .switch button[aria-pressed='true'],
	.card .switch button[aria-pressed='true']:hover {
		background: #2d2640;
		color: white;
	}
	.card {
		background: white;
		border-radius: 16px;
		box-shadow: 0 1px 0 rgb(0 0 0 / 0.06);
	}
	.card.open {
		display: flex;
		flex-direction: column;
		gap: 8px;
		/* Only as tall as its content, so that the other parts stay close by. */
		flex: 0 1 auto;
		min-height: 0;
		padding-bottom: 8px;
	}
	.card,
	.card h2,
	.bar {
		flex-shrink: 0;
	}
	.card.open {
		flex-shrink: 1;
	}
	.card.open > :global(:not(h2)) {
		margin: 0 8px;
	}
	.card .bar :global(button:not(.primary, .item, [aria-pressed='true'])) {
		background: #f6f1ea;
		box-shadow: none;
	}
	.card h2 {
		margin: 0;
		font: inherit;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		text-align: left;
		background: none;
		box-shadow: none;
		border-radius: 16px;
		padding: 8px 12px;
	}
	.name {
		font-size: 16px;
		white-space: nowrap;
	}
	.open .name {
		font-size: 21px;
	}
	.name small {
		display: block;
		font-size: 10.5px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		opacity: 0.55;
	}
	.name i {
		display: inline-block;
		width: 0.75em;
		height: 0.75em;
		border-radius: 50%;
		margin-right: 0.35em;
	}
	.about {
		margin-left: auto;
		font-size: 12.5px;
		font-weight: 500;
		opacity: 0.6;
		text-align: right;
	}
	.action {
		font-size: 13px;
		padding: 4px 10px;
		border-radius: 8px;
		background: #f6f1ea;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.editor-wrap {
		flex: 0 1 auto;
		min-height: 120px;
	}
	.editor-wrap:not(.brain) {
		max-height: 340px;
	}
	.run {
		min-width: 130px;
	}
	.bytes {
		margin-left: auto;
		font-size: 12px;
		font-weight: 700;
		opacity: 0.6;
		font-variant-numeric: tabular-nums;
	}
	.bytes.over {
		color: #d6336c;
		opacity: 1;
	}
	.load {
		display: flex;
		flex-direction: column;
		gap: 5px;
		flex-shrink: 0;
		border-top: 1px solid #efe7dc;
		padding: 7px 6px 0;
	}
	.load label {
		margin-right: auto;
		font-size: 14px;
		font-weight: 600;
	}
	.load input {
		flex: 1;
		font-size: 14px;
	}
	.load button {
		font-size: 14px;
	}
	dialog {
		width: min(680px, calc(100vw - 24px));
		max-height: 84vh;
		box-sizing: border-box;
		border: 0;
		border-radius: 20px;
		padding: 6px 22px 22px;
		color: inherit;
		font-size: 13.5px;
		line-height: 1.5;
	}
	dialog::backdrop {
		background: rgb(45 38 64 / 0.4);
	}
	.close {
		position: sticky;
		top: 8px;
		float: right;
	}
	@media (max-width: 900px) {
		header {
			gap: 8px;
		}
		.app {
			height: auto;
			min-height: 100vh;
		}
		main {
			grid-template-columns: minmax(0, 1fr);
		}
		.view {
			height: 55vh;
			flex: none;
		}
		.editor-wrap {
			max-height: 420px;
		}
	}
</style>
