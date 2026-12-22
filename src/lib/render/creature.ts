/**
 * Three.js representation of a creature, driven by recorded transforms.
 * Purely visual: nothing here feeds back into the simulation.
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { CreatureDef } from '../../../packages/challenges/index.ts';
import type { Replay } from '../../../packages/simulation/engine.ts';

export interface CreatureViewOptions {
	ghost?: boolean;
}

interface Eye {
	pupil: THREE.Mesh;
	/** Rest position of the pupil in the eye's local frame. */
	offset: THREE.Vector3;
	/** Wobble state (visual only). */
	pos: THREE.Vector2;
	vel: THREE.Vector2;
	radius: number;
	eye: THREE.Object3D;
}

const tmpQa = new THREE.Quaternion();
const tmpQb = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

export class CreatureView {
	readonly group = new THREE.Group();
	readonly bodies: THREE.Object3D[] = [];
	private skins: THREE.MeshStandardMaterial[] = [];
	private eyes: Eye[] = [];
	private masses: number[];
	private totalMass: number;
	readonly com = new THREE.Vector3();

	constructor(def: CreatureDef, opts: CreatureViewOptions = {}) {
		this.masses = def.bodies.map((b) => b.mass);
		this.totalMass = this.masses.reduce((a, b) => a + b, 0);
		const ghost = Boolean(opts.ghost);
		for (const b of def.bodies) {
			const holder = new THREE.Object3D();
			let geo: THREE.BufferGeometry;
			if (b.shape === 'box') {
				const r = Math.min(b.size[0], b.size[1], b.size[2]) * 0.22;
				geo = new RoundedBoxGeometry(b.size[0], b.size[1], b.size[2], 4, r);
			} else if (b.shape === 'sphere') {
				geo = new THREE.SphereGeometry(b.size[0], 28, 20);
			} else {
				geo = new THREE.CapsuleGeometry(b.size[0], b.size[1], 8, 16);
			}
			const mat = new THREE.MeshStandardMaterial({
				color: b.color,
				roughness: 0.55,
				metalness: 0.0,
				transparent: ghost,
				opacity: ghost ? 0.45 : 1,
				depthWrite: !ghost
			});
			this.skins.push(mat);
			const mesh = new THREE.Mesh(geo, mat);
			mesh.castShadow = !ghost;
			mesh.receiveShadow = !ghost;
			holder.add(mesh);
			this.group.add(holder);
			this.bodies.push(holder);
		}

		// Googly eyes: white sclera with a loose pupil that wobbles on its own.
		const sclera = new THREE.MeshStandardMaterial({
			color: '#ffffff',
			roughness: 0.25,
			transparent: ghost,
			opacity: ghost ? 0.5 : 1
		});
		const pupilMat = new THREE.MeshStandardMaterial({
			color: '#1d1b26',
			roughness: 0.3,
			transparent: ghost,
			opacity: ghost ? 0.5 : 1
		});
		for (const e of def.eyes) {
			const eye = new THREE.Object3D();
			eye.position.set(e.at[0], e.at[1], e.at[2]);
			const ball = new THREE.Mesh(new THREE.SphereGeometry(e.radius, 20, 14), sclera);
			ball.scale.set(1, 1, 1);
			ball.castShadow = !ghost;
			eye.add(ball);
			const pupil = new THREE.Mesh(new THREE.SphereGeometry(e.radius * 0.48, 16, 10), pupilMat);
			eye.add(pupil);
			// Eyes look along the direction from the body centre to the eye.
			const dir = new THREE.Vector3(e.at[0], e.at[1] * 0.3, e.at[2]).normalize();
			const offset = dir.multiplyScalar(e.radius * 0.62);
			pupil.position.copy(offset);
			this.bodies[e.body].add(eye);
			this.eyes.push({
				pupil,
				offset,
				pos: new THREE.Vector2(),
				vel: new THREE.Vector2(),
				radius: e.radius,
				eye
			});
		}
	}

	/** Colour each body, in body order. */
	setColors(colors: string[]) {
		this.skins.forEach((skin, i) => skin.color.set(colors[i]));
	}

	/** Apply recorded transforms at time t (seconds), interpolating between frames. */
	setTime(replay: Replay, t: number) {
		const f = Math.max(0, Math.min(replay.frames - 1, t / replay.dt));
		const i0 = Math.floor(f);
		const i1 = Math.min(replay.frames - 1, i0 + 1);
		const a = f - i0;
		const d = replay.data;
		const n = replay.bodies;
		this.com.set(0, 0, 0);
		for (let i = 0; i < n; i++) {
			const o0 = (i0 * n + i) * 7;
			const o1 = (i1 * n + i) * 7;
			const obj = this.bodies[i];
			obj.position.set(
				d[o0] + (d[o1] - d[o0]) * a,
				d[o0 + 1] + (d[o1 + 1] - d[o0 + 1]) * a,
				d[o0 + 2] + (d[o1 + 2] - d[o0 + 2]) * a
			);
			tmpQa.set(d[o0 + 3], d[o0 + 4], d[o0 + 5], d[o0 + 6]);
			tmpQb.set(d[o1 + 3], d[o1 + 4], d[o1 + 5], d[o1 + 6]);
			obj.quaternion.slerpQuaternions(tmpQa, tmpQb, a);
			this.com.addScaledVector(obj.position, this.masses[i] / this.totalMass);
		}
	}

	/** Show static poses (e.g. the spawn pose before any simulation exists). */
	setPoses(poses: { pos: number[]; rot: number[] }[]) {
		this.com.set(0, 0, 0);
		poses.forEach((p, i) => {
			this.bodies[i].position.set(p.pos[0], p.pos[1], p.pos[2]);
			this.bodies[i].quaternion.set(p.rot[0], p.rot[1], p.rot[2], p.rot[3]);
			this.com.addScaledVector(this.bodies[i].position, this.masses[i] / this.totalMass);
		});
	}

	/** Visual-only googly-eye physics, advanced with the render frame time. */
	wobble(dt: number) {
		dt = Math.min(dt, 1 / 20);
		for (const e of this.eyes) {
			// Gravity in the eye's local frame pulls the pupil down a little.
			e.eye.getWorldQuaternion(tmpQa).invert();
			tmpV.set(0, -1, 0).applyQuaternion(tmpQa);
			const k = 120;
			const damping = 6;
			e.vel.x += (tmpV.x * 9 - k * e.pos.x - damping * e.vel.x) * dt;
			e.vel.y += (tmpV.y * 9 - k * e.pos.y - damping * e.vel.y) * dt;
			e.pos.addScaledVector(e.vel, dt);
			const max = 0.35;
			if (e.pos.length() > max) e.pos.setLength(max);
			tmpV2.copy(e.offset);
			tmpV2.x += e.pos.x * e.radius;
			tmpV2.y += e.pos.y * e.radius;
			tmpV2.setLength(e.radius * 0.62);
			e.pupil.position.copy(tmpV2);
		}
	}

	/** Jiggle the eyes when the body accelerates (called with the same dt). */
	kick(strength: number) {
		for (const e of this.eyes) {
			e.vel.x += (Math.random() - 0.5) * strength;
			e.vel.y += (Math.random() - 0.5) * strength;
		}
	}

	dispose() {
		this.group.traverse((o) => {
			const m = o as THREE.Mesh;
			if (m.geometry) m.geometry.dispose();
			const mat = m.material as THREE.Material | THREE.Material[] | undefined;
			if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
			else mat?.dispose();
		});
	}
}
