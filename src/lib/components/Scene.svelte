<script lang="ts">
	import { untrack } from 'svelte';
	import { T, useTask, useThrelte } from '@threlte/core';
	import * as THREE from 'three';
	import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
	import type { App } from '../app.svelte.ts';
	import { CreatureView } from '../render/creature.ts';
	import { WorldView } from '../render/world.ts';
	import { spawnPoses } from '../../../packages/simulation/build.ts';

	let { app }: { app: App } = $props();

	const { dom, scene } = useThrelte();

	let camera = $state.raw<THREE.PerspectiveCamera>();
	let worldView = $state.raw<WorldView>();
	let creatureView = $state.raw<CreatureView>();
	let rivalViews = $state.raw<{ id: number; view: CreatureView }[]>([]);
	let controls: OrbitControls | undefined;

	const focus = new THREE.Vector3();
	const prevFocus = new THREE.Vector3();
	const tmp = new THREE.Vector3();
	const CAMERA_OFFSET = new THREE.Vector3(-1.1, 0.75, 1.5);

	$effect(() => {
		const w = new WorldView(app.world);
		worldView = w;
		scene.background = new THREE.Color(app.world.sky);
		scene.fog = new THREE.Fog(app.world.sky, 14, 45);
		return () => w.dispose();
	});

	$effect(() => {
		const c = new CreatureView(app.creature, { main: true });
		c.setPoses(spawnPoses({ world: app.world, creature: app.creature }).poses);
		creatureView = c;
		return () => c.dispose();
	});

	// Separate from building the view, so a new brain doesn't reset the camera.
	$effect(() => {
		creatureView?.setColors(app.critter.colors);
		creatureView?.setName(app.critter.name, app.critter.color);
	});
	$effect(() => {
		creatureView?.setOutlined(app.rivals.length > 0);
	});

	// One view per rival; the ones that are already there stay as they are.
	$effect(() => {
		const before = untrack(() => rivalViews);
		const views: typeof before = [];
		for (const rival of app.rivals) {
			if (!rival.result?.replay) continue;
			let view = before.find((v) => v.id === rival.id)?.view;
			if (!view) {
				view = new CreatureView(rival.creature);
				view.setColors(rival.critter.colors);
				view.setName(rival.critter.name, rival.critter.color);
			}
			views.push({ id: rival.id, view });
		}
		for (const old of before) if (!views.some((v) => v.view === old.view)) old.view.dispose();
		rivalViews = views;
	});

	/** The critter that the camera follows. */
	const followed = () => rivalViews.find((v) => v.id === app.focus)?.view ?? creatureView;

	$effect(() => {
		if (!camera) return;
		const c = new OrbitControls(camera, dom);
		c.enableDamping = true;
		c.dampingFactor = 0.08;
		c.maxPolarAngle = Math.PI * 0.49;
		c.minDistance = 0.4;
		c.maxDistance = 25;
		controls = c;
		return () => {
			c.dispose();
			controls = undefined;
		};
	});

	function resetCamera() {
		const view = followed();
		if (!camera || !controls || !view) return;
		focus.copy(view.com);
		prevFocus.copy(focus);
		camera.position.copy(focus).add(CAMERA_OFFSET);
		controls.target.copy(focus);
		controls.update();
	}

	$effect(() => {
		void app.cameraResetToken;
		void creatureView;
		void camera;
		// Switching to another critter glides there, so it is not a reason to reset.
		untrack(resetCamera);
	});

	let sun = $state.raw<THREE.DirectionalLight>();

	useTask((delta) => {
		const result = app.result;
		const replay = result?.replay;
		if (app.playing && replay) {
			const next = app.time + delta * app.speed;
			if (next >= app.duration) {
				app.time = app.duration;
				app.playing = false;
			} else app.time = next;
		}
		// Names that would cover each other are stacked, with the player's own at the bottom.
		const tags: THREE.Vector3[] = [];
		if (creatureView) {
			if (replay) creatureView.setTime(replay, app.time);
			creatureView.wobble(delta);
			creatureView.followTag(delta, tags);
		}
		for (const rival of app.rivals) {
			const view = rivalViews.find((v) => v.id === rival.id)?.view;
			if (!view || !rival.result?.replay) continue;
			view.setTime(rival.result.replay, app.time);
			view.wobble(delta);
			view.followTag(delta, tags);
		}
		const view = followed();
		if (view && camera && controls) {
			// Follow the critter from whichever side the player is looking.
			// Up and down is calmer, so that the view doesn't shake with every step.
			const rate = delta * Math.max(1, app.speed);
			const along = 1 - Math.exp(-rate * 10);
			focus.x += (view.com.x - focus.x) * along;
			focus.z += (view.com.z - focus.z) * along;
			focus.y += (view.com.y - focus.y) * (1 - Math.exp(-rate * 4));
			tmp.copy(focus).sub(prevFocus);
			camera.position.add(tmp);
			controls.target.add(tmp);
			prevFocus.copy(focus);
			controls.update();
		}
		if (view && worldView) {
			const { radius, feet } = view.extent();
			// With some room around it, to see where it is going.
			worldView.keepVisible(view.com, radius * 1.3, feet);
		}
		if (sun && view) {
			sun.position.copy(view.com).add(tmp.set(2.5, 6, 2));
			sun.target.position.copy(view.com);
			sun.target.updateMatrixWorld();
		}
	});
</script>

<T.PerspectiveCamera
	makeDefault
	fov={42}
	near={0.05}
	far={120}
	position={[-1.1, 1, 1.5]}
	bind:ref={camera}
/>

<T.HemisphereLight args={['#ffffff', '#b7d8a8', 1.6]} />
<T.DirectionalLight
	bind:ref={sun}
	intensity={2.2}
	castShadow
	shadow.mapSize={[2048, 2048]}
	shadow.camera.left={-4}
	shadow.camera.right={4}
	shadow.camera.top={4}
	shadow.camera.bottom={-4}
	shadow.camera.near={0.5}
	shadow.camera.far={20}
	shadow.bias={-0.0004}
	shadow.radius={4}
/>

{#if worldView}
	<T is={worldView.group} />
{/if}
{#if creatureView}
	<T is={creatureView.group} />
{/if}
{#each rivalViews as { id, view } (id)}
	<T is={view.group} />
{/each}
