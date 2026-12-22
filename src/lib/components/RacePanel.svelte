<script lang="ts">
	import type { EvaluationResult } from '../../../packages/simulation/engine.ts';
	import { MAX_RIVALS, type App, type Rival } from '../app.svelte.ts';
	import Menu from './Menu.svelte';

	let { app }: { app: App } = $props();

	let links = $state('');

	const racing = $derived(app.rivals.length > 0);
	const finished = $derived(app.result !== null && app.time >= app.duration);
	/** The final score, which the distance reaches at the end of the run. */
	const score = $derived(
		app.result && app.result.status !== 'brain-error' ? String(app.result.score) : ''
	);

	function distance(result: EvaluationResult | null): number | null {
		const replay = result?.replay;
		if (!replay || result.status === 'brain-error') return null;
		return replay.progress[Math.min(replay.frames - 1, Math.round(app.time / replay.dt))];
	}
	const own = $derived(distance(app.result));
	const all = $derived([own, ...app.rivals.map((r) => distance(r.result))]);

	/** Position in the race right now. The rows themselves stay put, so they are easy to click. */
	function place(d: number | null): string {
		return d === null ? '–' : String(1 + all.filter((x) => x !== null && x > d).length);
	}

	function add(e: SubmitEvent, close: () => void) {
		e.preventDefault();
		if (!app.addRivals(links)) return;
		links = '';
		close();
	}
</script>

{#snippet value(d: number | null, waiting: boolean)}
	{#if d !== null}{d.toFixed(2)}<small> m</small>{:else if waiting}…{:else}—{/if}
{/snippet}

{#snippet row(rival: Rival | null)}
	{const critter = $derived(rival?.critter ?? app.critter)}
	{const d = $derived(rival ? distance(rival.result) : own)}
	{const focused = $derived(app.focus === (rival?.id ?? null))}
	<li class={{ focused }}>
		<button
			type="button"
			class="follow"
			aria-pressed={focused}
			title="Follow {critter.name} the {critter.species} with the camera"
			onclick={() => (app.focus = rival?.id ?? null)}
		>
			<span class="place">{place(d)}</span>
			<i style:background={critter.color}></i>
			<span class="name">{critter.name}</span>
			{#if !rival}<span class="about">yours</span>
			{:else if critter.species !== app.critter.species}
				<span class="about">{critter.species}</span>
			{/if}
			{#if rival}
				<span class={['value', { finished }]} title={rival.error}>
					{@render value(d, rival.running)}
				</span>
			{:else}
				<span class={['value', { finished }]} data-testid="score" data-score={score}>
					{@render value(d, app.running)}
				</span>
			{/if}
		</button>
		{#if rival}
			<button
				type="button"
				class="remove"
				aria-label="Remove {critter.name}"
				title="Remove from the race"
				onclick={() => app.removeRival(rival.id)}
			>
				×
			</button>
		{/if}
	</li>
	{#if rival && focused}
		<li class="more">
			<button type="button" onclick={() => app.adopt(rival)}>
				Work on this {rival.critter.species === app.critter.species ? 'brain' : 'critter'}
			</button>
		</li>
	{/if}
{/snippet}

<div class="race">
	{#if racing}
		<ul aria-label="Race" data-testid="race">
			{@render row(null)}
			{#each app.rivals as rival (rival.id)}{@render row(rival)}{/each}
		</ul>
	{:else}
		<div class="distance">
			<span class="label">{finished ? 'score' : 'distance'}</span>
			<span class={['value', { finished }]} data-testid="score" data-score={score}>
				{@render value(own ?? (app.result ? null : 0), false)}
			</span>
		</div>
	{/if}
	<div class="add">
		<Menu label={racing ? '+ Add' : '+ Race'} wide align="left">
			{#snippet children(close: () => void)}
				{#if app.rivals.length >= MAX_RIVALS}
					<p>The race is full. Remove a critter to add another.</p>
				{:else}
					<form onsubmit={(e: SubmitEvent) => add(e, close)}>
						<label for="rivals">Race against others</label>
						<small class="hint">
							Any critter with a brain, from any course. They all run on this one.
						</small>
						<textarea
							id="rivals"
							rows="3"
							bind:value={links}
							placeholder="Paste one or more links"
							onkeydown={(e: KeyboardEvent) => {
								if (e.key !== 'Enter' || e.shiftKey) return;
								e.preventDefault();
								(e.currentTarget as HTMLTextAreaElement).form?.requestSubmit();
							}}></textarea>
						{#if app.raceError}
							<div class="error" role="alert">{app.raceError}</div>
						{/if}
						<button type="submit" class="primary" disabled={!links.trim()}>Add to race</button>
					</form>
					{#if app.best && app.best.brain !== app.brain}
						<button
							type="button"
							class="item"
							onclick={() => {
								app.addBest();
								close();
							}}
						>
							Add your best so far<small>{app.best.score.toFixed(2)} m</small>
						</button>
					{/if}
				{/if}
			{/snippet}
		</Menu>
	</div>
</div>

<style>
	.race {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		min-width: 0;
	}
	.race > * {
		pointer-events: auto;
	}
	.distance,
	ul {
		background: rgb(255 255 255 / 0.88);
		border-radius: 14px;
	}
	.distance {
		padding: 6px 12px;
		display: flex;
		flex-direction: column;
		line-height: 1.05;
	}
	.label {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		opacity: 0.6;
	}
	.value {
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.distance .value {
		font-size: 26px;
	}
	.distance .value small {
		font-size: 14px;
	}
	.value.finished {
		color: #d9480f;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 4px;
		width: 275px;
		max-width: 100%;
		box-sizing: border-box;
	}
	li {
		display: flex;
		align-items: center;
		border-radius: 10px;
	}
	li.focused {
		background: #ffe9d6;
	}
	li:hover:not(.focused) {
		background: #fff4e8;
	}
	li button,
	li button:hover:not(:disabled) {
		background: none;
		box-shadow: none;
	}
	.follow {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 5px 8px;
		font-size: 14px;
		text-align: left;
	}
	.place {
		width: 1em;
		font-size: 12px;
		opacity: 0.6;
		font-variant-numeric: tabular-nums;
	}
	i {
		flex: none;
		width: 11px;
		height: 11px;
		border-radius: 50%;
	}
	.name {
		white-space: nowrap;
	}
	.about {
		font-size: 11px;
		font-weight: 500;
		opacity: 0.65;
	}
	.about {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.hint {
		opacity: 0.7;
		margin-top: -5px;
	}
	.follow .value {
		margin-left: auto;
		white-space: nowrap;
	}
	.remove {
		padding: 3px 9px;
		font-size: 16px;
		line-height: 1.2;
		opacity: 0.6;
	}
	/* Keeps the distances in one column: your own critter can't be removed. */
	li:first-child {
		padding-right: 29px;
	}
	.more button {
		font-size: 12.5px;
		padding: 3px 8px 6px 34px;
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.add {
		font-size: 14px;
	}
	@media (max-width: 900px) {
		ul {
			width: 215px;
		}
		.about {
			display: none;
		}
	}
	form {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 7px;
		padding: 4px 6px 6px;
	}
	label {
		font-weight: 600;
	}
	textarea {
		width: 100%;
		box-sizing: border-box;
		resize: vertical;
		font: inherit;
		word-break: break-all;
		border: 1px solid #e5dccf;
		border-radius: 10px;
		padding: 7px 10px;
	}
	.error {
		background: #ffe3ea;
		color: #8a1538;
		border-radius: 10px;
		padding: 7px 10px;
		font-size: 13px;
	}
</style>
