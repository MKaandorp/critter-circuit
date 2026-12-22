<script lang="ts">
	import { Canvas } from '@threlte/core';
	import * as THREE from 'three';
	import RacePanel from './RacePanel.svelte';
	import Scene from './Scene.svelte';
	import type { App } from '../app.svelte.ts';

	let { app }: { app: App } = $props();
</script>

<div class="viewport">
	<Canvas
		shadows={THREE.PCFShadowMap}
		toneMapping={THREE.NeutralToneMapping}
		createRenderer={(canvas: HTMLCanvasElement) =>
			new THREE.WebGLRenderer({
				canvas,
				powerPreference: 'high-performance',
				antialias: true,
				alpha: true,
				// Keeps the player's own critter visible between the others.
				stencil: true
			})}
	>
		<Scene {app} />
	</Canvas>
	<div class="hud">
		<RacePanel {app} />
		<div class="clock">{app.time.toFixed(2)} / {app.duration.toFixed(0)} s</div>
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
	.clock {
		margin-left: auto;
		background: rgb(255 255 255 / 0.85);
		border-radius: 12px;
		padding: 6px 10px;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		font-size: 13px;
		font-weight: 600;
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
