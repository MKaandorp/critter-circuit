<script lang="ts">
	import { Canvas } from '@threlte/core';
	import * as THREE from 'three';
	import Scene from './Scene.svelte';
	import type { App } from '../app.svelte.ts';

	let { app }: { app: App } = $props();

	const progress = $derived.by(() => {
		const r = app.result?.replay;
		if (!r) return 0;
		const f = Math.min(r.frames - 1, Math.round(app.time / r.dt));
		return r.progress[f];
	});
	const ghostProgress = $derived.by(() => {
		const r = app.ghost?.result?.replay;
		if (!r) return null;
		const f = Math.min(r.frames - 1, Math.round(app.time / r.dt));
		return r.progress[f];
	});
</script>

<div class="viewport">
	<Canvas shadows={THREE.PCFShadowMap} toneMapping={THREE.NeutralToneMapping}>
		<Scene {app} />
	</Canvas>
	<div class="hud">
		<div class="distance" data-testid="live-distance">
			<span class="label">distance</span>
			<span class="value">{progress.toFixed(2)}<small> m</small></span>
		</div>
		{#if ghostProgress !== null}
			<div class="distance ghost">
				<span class="label">{app.ghostCritter?.name}</span>
				<span class="value">{ghostProgress.toFixed(2)}<small> m</small></span>
			</div>
		{/if}
		<div class="clock">{app.time.toFixed(2)} / {app.duration.toFixed(0)} s</div>
	</div>
	<div class="critter" data-testid="critter-name">
		<i style:background={app.critter.color}></i>
		{app.critter.title}
	</div>
	{#if app.running}
		<div class="busy">simulating…</div>
	{/if}
</div>

<style>
	.viewport {
		position: relative;
		width: 100%;
		height: 100%;
		min-height: 320px;
		border-radius: 22px;
		overflow: hidden;
		background: #bfe3ff;
		box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.06);
	}
	.hud {
		position: absolute;
		inset: 14px 14px auto 14px;
		display: flex;
		gap: 10px;
		pointer-events: none;
		align-items: flex-start;
	}
	.distance {
		background: rgb(255 255 255 / 0.85);
		backdrop-filter: blur(6px);
		border-radius: 14px;
		padding: 6px 12px;
		display: flex;
		flex-direction: column;
		line-height: 1.05;
	}
	.distance.ghost {
		background: rgb(122 167 255 / 0.85);
		color: white;
	}
	.label {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		opacity: 0.6;
	}
	.value {
		font-size: 26px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.value small {
		font-size: 14px;
		font-weight: 600;
	}
	.clock {
		margin-left: auto;
		background: rgb(255 255 255 / 0.85);
		border-radius: 12px;
		padding: 6px 10px;
		font-variant-numeric: tabular-nums;
		font-size: 13px;
		font-weight: 600;
	}
	.critter {
		position: absolute;
		left: 14px;
		bottom: 14px;
		display: flex;
		align-items: center;
		gap: 8px;
		background: rgb(255 255 255 / 0.85);
		backdrop-filter: blur(6px);
		border-radius: 999px;
		padding: 6px 14px 6px 8px;
		font-size: 15px;
		font-weight: 700;
	}
	.critter i {
		width: 16px;
		height: 16px;
		border-radius: 50%;
	}
	.busy {
		position: absolute;
		bottom: 14px;
		left: 50%;
		transform: translateX(-50%);
		background: #2d2640;
		color: white;
		padding: 6px 14px;
		border-radius: 999px;
		font-size: 13px;
		font-weight: 600;
	}
</style>
