<script lang="ts">
	import { onMount } from 'svelte';
	import { agentPrompt } from '../lib/agent-prompt.ts';
	import { App } from '../lib/app.svelte.ts';
	import Viewport from '../lib/components/Viewport.svelte';
	import CodeEditor from '../lib/components/CodeEditor.svelte';
	import SizeMeter from '../lib/components/SizeMeter.svelte';
	import ApiReference from '../lib/components/ApiReference.svelte';
	import CliHelp from '../lib/components/CliHelp.svelte';
	import CourseCreator from '../lib/components/CourseCreator.svelte';
	import { speciesName } from '../../packages/identity/index.ts';
	import { CREATURES, WORLDS } from '../../packages/challenges/index.ts';

	const app = new App();
	let tab = $state<'brain' | 'api' | 'cli' | 'race' | 'course'>('brain');
	let compareInput = $state('');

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
	const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–');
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
		<div class="pickers">
			<label>
				<span>World</span>
				<select
					value={app.worldPresetId}
					onchange={(e) => app.selectWorld(e.currentTarget.value)}
					data-testid="world-select"
				>
					{#each WORLDS as w (w.id)}<option value={w.id}>{w.label}</option>{/each}
					{#if app.worldPresetId === 'custom'}<option value="custom">
							{app.world.name} (custom)
						</option>{/if}
				</select>
			</label>
			<label>
				<span>Creature</span>
				<select
					value={app.creaturePresetId}
					onchange={(e) => app.selectCreature(e.currentTarget.value)}
					data-testid="creature-select"
				>
					{#each CREATURES as c (c.id)}<option value={c.id} title={c.blurb}>
							{speciesName(c.def)}
						</option>{/each}
					{#if app.creaturePresetId === 'custom'}<option value="custom">
							{app.critter.species} (custom)
						</option>{/if}
				</select>
			</label>
		</div>
		<div class="share">
			<SizeMeter sizes={app.sizes} />
			<button
				class="primary"
				title="Copy a prompt that lets your AI assistant solve this challenge"
				onclick={() => app.copy(agentPrompt(app.challengeUrl, app.duration), 'Prompt')}
				data-testid="copy-prompt"
			>
				Copy AI prompt
			</button>
			<button
				onclick={() => app.copy(app.challengeUrl, 'Challenge URL')}
				data-testid="copy-challenge"
			>
				Copy challenge
			</button>
			<button
				class="primary"
				disabled={app.brainOverLimit}
				title={app.brainOverLimit
					? 'Brain exceeds the 2,048-byte compressed budget'
					: 'Copy a link with this brain'}
				onclick={() => app.copy(app.solutionUrl, 'Solution URL')}
				data-testid="copy-solution"
			>
				Copy solution
			</button>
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
					onclick={() => (app.playing = !app.playing)}
					disabled={!r?.replay}
					aria-label={app.playing ? 'Pause' : 'Play'}
				>
					{#if app.playing}❚❚{:else}▶{/if}
				</button>
				<button
					class="icon"
					onclick={() => {
						app.time = 0;
						app.playing = true;
					}}
					disabled={!r?.replay}
					aria-label="Restart"
				>
					↺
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
					{#each speeds as s (s)}<option value={s}>
							{s < 1 ? `${s}× slow-mo` : `${s}×`}
						</option>{/each}
				</select>
				<div class="seg">
					<button class={{ on: app.camera === 'follow' }} onclick={() => (app.camera = 'follow')}>
						Follow
					</button>
					<button class={{ on: app.camera === 'orbit' }} onclick={() => (app.camera = 'orbit')}>
						Orbit
					</button>
					<button onclick={() => app.cameraResetToken++} aria-label="Reset camera">⌖</button>
				</div>
			</div>
			<div class="metrics" data-testid="metrics">
				<div class="score">
					<span>score</span>
					<strong
						data-testid="score"
						data-score={r && r.status !== 'brain-error' ? String(r.score) : ''}
					>
						{r ? (r.status === 'brain-error' ? '—' : fmt(r.score)) : '…'}
					</strong>
					<small>m</small>
				</div>
				{#if r && r.status !== 'brain-error'}
					<div><span>lateral</span>{fmt(r.lateralDisplacement)} m</div>
					<div><span>avg speed</span>{fmt(r.averageSpeed)} m/s</div>
					<div><span>max speed</span>{fmt(r.maximumSpeed)} m/s</div>
					<div><span>upright</span>{fmt(r.timeUpright * 100, 0)}%</div>
					<div><span>falls</span>{r.falls}</div>
					<div><span>sim time</span>{fmt(r.simulationTimeMs, 0)} ms</div>
				{/if}
				{#if app.ghost?.result}
					<div class="ghost-score">
						<span>{app.ghostCritter?.name}</span>{fmt(app.ghost.result.score)} m
					</div>
				{/if}
			</div>
		</section>

		<aside>
			<nav class="tabs">
				<button class={{ on: tab === 'brain' }} onclick={() => (tab = 'brain')}>Brain</button>
				<button class={{ on: tab === 'api' }} onclick={() => (tab = 'api')}>API</button>
				<button class={{ on: tab === 'cli' }} onclick={() => (tab = 'cli')}>AI agent</button>
				<button class={{ on: tab === 'race' }} onclick={() => (tab = 'race')}>Race</button>
				<button class={{ on: tab === 'course' }} onclick={() => (tab = 'course')}> Course </button>
			</nav>

			{#if tab === 'brain'}
				<div class="brain">
					<div class="editor-wrap">
						<CodeEditor bind:value={app.brain} {errorLine} onrun={() => app.run()} />
					</div>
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
					{#if app.simError}
						<div class="banner error">{app.simError}</div>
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
					<div class="brain-actions">
						<button
							class="primary run"
							onclick={() => app.run()}
							disabled={app.running}
							data-testid="run"
						>
							{app.running ? 'Simulating…' : app.dirty ? 'Run ⌘⏎' : 'Run again'}
						</button>
						<button
							onclick={() => app.restoreBest()}
							disabled={!app.best || app.best.brain === app.brain}
						>
							Restore best{app.best ? ` (${fmt(app.best.score)} m)` : ''}
						</button>
						<span class={['bytes', { over: app.brainOverLimit }]}>{app.brainBytes} / 2048 B</span>
					</div>
				</div>
			{:else if tab === 'api'}
				<div class="scroll"><ApiReference creature={app.creature} world={app.world} /></div>
			{:else if tab === 'cli'}
				<div class="scroll"><CliHelp challengeUrl={app.challengeUrl} seconds={app.duration} /></div>
			{:else if tab === 'course'}
				<div class="scroll">
					<CourseCreator
						challengeUrl={app.challengeUrl}
						oncopy={(prompt: string) => app.copy(prompt, 'Prompt')}
					/>
				</div>
			{:else}
				<div class="scroll race">
					<p>
						Paste another solution URL for this challenge to race it as a ghost. Each creature is
						simulated independently.
					</p>
					<form
						onsubmit={(e) => {
							e.preventDefault();
							void app.compare(compareInput);
						}}
					>
						<input
							bind:value={compareInput}
							placeholder="https://…#/1/…/…/…"
							aria-label="Solution URL to race"
						/>
						<button class="primary" type="submit">Race</button>
					</form>
					{#if app.ghost}
						{#if app.ghost.running}
							<p>Simulating ghost…</p>
						{:else if app.ghost.error}
							<div class="banner error">{app.ghost.error}</div>
							{#if app.ghost.error.includes('different challenge')}
								<button onclick={() => app.ghost && app.openUrl(app.ghost.url)}>
									Open that challenge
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
							<button onclick={() => app.ghost && (app.brain = app.ghost.brain)}>
								Load ghost brain into editor
							</button>
							<button onclick={() => (app.ghost = null)}>Remove ghost</button>
						{/if}
					{/if}
				</div>
			{/if}
		</aside>
	</main>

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
	.pickers {
		display: flex;
		gap: 10px;
	}
	.pickers label {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		font-weight: 600;
		opacity: 0.9;
	}
	.pickers span {
		opacity: 0.6;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	select {
		border: 0;
		background: white;
		border-radius: 10px;
		padding: 6px 10px;
		box-shadow: 0 1px 0 rgb(0 0 0 / 0.06);
	}
	.share {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 8px;
	}
	button {
		border: 0;
		background: white;
		border-radius: 10px;
		padding: 7px 12px;
		cursor: pointer;
		font-weight: 600;
		box-shadow: 0 1px 0 rgb(0 0 0 / 0.08);
		color: inherit;
	}
	button:hover:not(:disabled) {
		background: #fff4e8;
	}
	button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	button.primary {
		background: #ff8a5c;
		color: white;
	}
	button.primary:hover:not(:disabled) {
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
	.icon {
		width: 38px;
		text-align: center;
		padding: 7px 0;
	}
	.scrub {
		flex: 1;
		accent-color: #ff8a5c;
	}
	.seg {
		display: flex;
		background: white;
		border-radius: 10px;
		padding: 2px;
	}
	.seg button {
		box-shadow: none;
		padding: 5px 10px;
	}
	.seg button.on,
	.tabs button.on {
		background: #2d2640;
		color: white;
	}
	.metrics {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
		align-items: baseline;
		background: white;
		border-radius: 16px;
		padding: 10px 16px;
		font-variant-numeric: tabular-nums;
		font-size: 14px;
		font-weight: 600;
	}
	.metrics span {
		display: block;
		font-size: 10.5px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		opacity: 0.5;
		font-weight: 700;
	}
	.metrics .score strong {
		font-size: 30px;
		color: #ff6a3d;
	}
	.metrics .ghost-score {
		color: #4f7fe0;
	}
	aside {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-height: 0;
	}
	.tabs {
		display: flex;
		gap: 4px;
		background: white;
		padding: 3px;
		border-radius: 12px;
		align-self: flex-start;
	}
	.tabs button {
		box-shadow: none;
		white-space: nowrap;
	}
	.brain {
		display: flex;
		flex-direction: column;
		gap: 8px;
		flex: 1;
		min-height: 0;
	}
	.editor-wrap {
		flex: 1;
		min-height: 200px;
	}
	.brain-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.run {
		min-width: 120px;
	}
	.brain-actions button {
		white-space: nowrap;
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
	.scroll {
		flex: 1;
		overflow: auto;
		background: white;
		border-radius: 16px;
		padding: 4px 16px 16px;
		font-size: 13.5px;
		line-height: 1.5;
	}
	.race form {
		display: flex;
		gap: 6px;
	}
	.race input {
		flex: 1;
		border: 1px solid #e5dccf;
		border-radius: 10px;
		padding: 7px 10px;
		min-width: 0;
	}
	.race button {
		margin: 8px 6px 0 0;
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
	@media (max-width: 900px) {
		.app {
			height: auto;
			min-height: 100vh;
		}
		main {
			grid-template-columns: 1fr;
		}
		.view {
			height: 55vh;
			flex: none;
		}
		.editor-wrap {
			height: 360px;
			flex: none;
		}
	}
</style>
