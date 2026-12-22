/**
 * Three.js representation of a creature, driven by recorded transforms.
 * Purely visual: nothing here feeds back into the simulation.
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { BodyDef, CreatureDef } from '../../../packages/challenges/index.ts';
import type { Replay } from '../../../packages/simulation/engine.ts';

export interface CreatureViewOptions {
	/** The player's own critter, which can be outlined. */
	main?: boolean;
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

/** Space between the highest body part and the middle of the name tag, in metres. */
const TAG_GAP = 0.07;
const TAG_HEIGHT = 0.075;

/**
 * Material for an outline of constant width on screen. It is drawn after the
 * course and before the critter itself, without writing depth, so that only the
 * line around the whole silhouette remains.
 */
function outlineMaterial(color: string, width: number): THREE.MeshBasicMaterial {
	const material = new THREE.MeshBasicMaterial({
		color,
		side: THREE.BackSide,
		depthWrite: false,
		toneMapped: false,
		fog: false
	});
	material.onBeforeCompile = (shader) => {
		shader.uniforms.outlineWidth = { value: width };
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', '#include <common>\nuniform float outlineWidth;')
			.replace(
				'#include <begin_vertex>',
				`#include <begin_vertex>
				transformed += normalize(normal) * outlineWidth * -(modelViewMatrix * vec4(position, 1.0)).z;`
			);
	};
	return material;
}

/** The critter's name in its own colour, outlined so that it is readable on any background. */
function nameTexture(name: string, color: string): { map: THREE.CanvasTexture; aspect: number } {
	const font = '700 72px ui-rounded, "SF Pro Rounded", Nunito, system-ui, sans-serif';
	const canvas = document.createElement('canvas');
	const g = canvas.getContext('2d')!;
	g.font = font;
	canvas.width = Math.ceil(g.measureText(name).width) + 40;
	canvas.height = 112;
	// Resizing a canvas resets its state.
	g.font = font;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.lineJoin = 'round';
	g.lineWidth = 16;
	g.strokeStyle = '#ffffff';
	g.strokeText(name, canvas.width / 2, 58);
	g.fillStyle = color;
	g.fillText(name, canvas.width / 2, 58);
	const map = new THREE.CanvasTexture(canvas);
	map.colorSpace = THREE.SRGBColorSpace;
	map.anisotropy = 4;
	return { map, aspect: canvas.width / canvas.height };
}

/** How far a body reaches above its centre. */
function reachUp(b: BodyDef, rotation: THREE.Quaternion): number {
	if (b.shape === 'sphere') return b.size[0];
	// The world's up direction, seen from the body.
	tmpV.set(0, 1, 0).applyQuaternion(tmpQa.copy(rotation).invert());
	if (b.shape === 'capsule') return (Math.abs(tmpV.y) * b.size[1]) / 2 + b.size[0];
	return (
		(Math.abs(tmpV.x) * b.size[0] + Math.abs(tmpV.y) * b.size[1] + Math.abs(tmpV.z) * b.size[2]) / 2
	);
}

export class CreatureView {
	readonly group = new THREE.Group();
	readonly bodies: THREE.Object3D[] = [];
	private skins: THREE.MeshStandardMaterial[] = [];
	private eyes: Eye[] = [];
	private masses: number[];
	private totalMass: number;
	readonly com = new THREE.Vector3();
	private def: CreatureDef;
	private tag: THREE.Sprite;
	private tagPlaced = false;
	private outline: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];

	constructor(def: CreatureDef, opts: CreatureViewOptions = {}) {
		this.masses = def.bodies.map((b) => b.mass);
		this.totalMass = this.masses.reduce((a, b) => a + b, 0);
		this.def = def;
		this.tag = new THREE.Sprite(
			new THREE.SpriteMaterial({
				transparent: true,
				depthTest: false,
				depthWrite: false,
				toneMapped: false,
				fog: false
			})
		);
		this.tag.visible = false;
		this.tag.renderOrder = opts.main ? 4 : 3;
		this.group.add(this.tag);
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
				metalness: 0.0
			});
			this.skins.push(mat);
			const mesh = new THREE.Mesh(geo, mat);
			mesh.castShadow = true;
			mesh.receiveShadow = true;
			holder.add(mesh);
			this.group.add(holder);
			this.bodies.push(holder);
		}

		// Googly eyes: white sclera with a loose pupil that wobbles on its own.
		const sclera = new THREE.MeshStandardMaterial({
			color: '#ffffff',
			roughness: 0.25
		});
		const pupilMat = new THREE.MeshStandardMaterial({
			color: '#1d1b26',
			roughness: 0.3
		});
		for (const e of def.eyes) {
			const eye = new THREE.Object3D();
			eye.position.set(e.at[0], e.at[1], e.at[2]);
			const ball = new THREE.Mesh(new THREE.SphereGeometry(e.radius, 20, 14), sclera);
			ball.scale.set(1, 1, 1);
			ball.castShadow = true;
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
		const parts: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
		this.group.traverse((o) => {
			if (o instanceof THREE.Mesh) parts.push(o as (typeof parts)[number]);
		});
		if (opts.main) this.addOutline(parts);
		// Critters run through each other. The player's own marks its pixels, and
		// the others are drawn last and leave those alone, so that it stays visible.
		for (const part of [...parts, ...this.outline]) {
			part.material.stencilWrite = true;
			part.material.stencilRef = 1;
			if (opts.main) part.material.stencilZPass = THREE.ReplaceStencilOp;
			else {
				part.material.stencilFunc = THREE.NotEqualStencilFunc;
				part.renderOrder = 3;
			}
		}
	}

	private addOutline(parts: THREE.Mesh[]) {
		const material = outlineMaterial('#1d1b26', 0.0045);
		for (const part of parts) {
			part.renderOrder = 2;
			const line = new THREE.Mesh(part.geometry, material);
			line.renderOrder = 1;
			line.visible = false;
			part.add(line);
			this.outline.push(line);
		}
	}

	/** Makes this critter stand out between others. */
	setOutlined(on: boolean) {
		for (const line of this.outline) line.visible = on;
	}

	/** Colour each body, in body order. */
	setColors(colors: string[]) {
		this.skins.forEach((skin, i) => skin.color.set(colors[i]));
	}

	/** Show the individual's name above its head. */
	setName(name: string, color: string) {
		const { map, aspect } = nameTexture(name, color);
		this.tag.material.map?.dispose();
		this.tag.material.map = map;
		this.tag.material.needsUpdate = true;
		this.tag.scale.set(TAG_HEIGHT * aspect, TAG_HEIGHT, 1);
		this.tag.visible = true;
	}

	/**
	 * Moves the name tag along, smoothly so that it stays readable; call after posing the bodies.
	 * `placed` holds the tags that are already there, which this one stays clear of.
	 */
	followTag(dt: number, placed: THREE.Vector3[] = []) {
		// The head is the part with the eyes.
		const head = this.def.eyes.length ? this.bodies[this.def.eyes[0].body].position : this.com;
		let top = -Infinity;
		this.bodies.forEach((o, i) => {
			top = Math.max(top, o.position.y + reachUp(this.def.bodies[i], o.quaternion));
		});
		tmpV2.set(head.x, top + TAG_GAP, head.z);
		for (const other of placed) {
			const near = Math.hypot(other.x - tmpV2.x, other.z - tmpV2.z) < 0.4;
			if (near) tmpV2.y = Math.max(tmpV2.y, other.y + TAG_HEIGHT);
		}
		placed.push(tmpV2.clone());
		// Don't glide across the course when the replay restarts or is scrubbed.
		const jump = !this.tagPlaced || this.tag.position.distanceTo(tmpV2) > 0.6;
		this.tag.position.lerp(tmpV2, jump ? 1 : 1 - Math.exp(-dt * 12));
		this.tagPlaced = true;
	}

	/** Distance from the centre of mass to the outermost part, and the height of the lowest point. */
	extent(): { radius: number; feet: number } {
		let radius = 0;
		let feet = Infinity;
		this.bodies.forEach((o, i) => {
			const b = this.def.bodies[i];
			const size =
				b.shape === 'sphere'
					? b.size[0]
					: b.shape === 'capsule'
						? b.size[0] + b.size[1] / 2
						: Math.hypot(...b.size) / 2;
			radius = Math.max(radius, o.position.distanceTo(this.com) + size);
			// Every shape reaches as far down as up.
			feet = Math.min(feet, o.position.y - reachUp(b, o.quaternion));
		});
		return { radius, feet };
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
		this.tag.material.map?.dispose();
		this.group.traverse((o) => {
			const m = o as THREE.Mesh;
			if (m.geometry) m.geometry.dispose();
			const mat = m.material as THREE.Material | THREE.Material[] | undefined;
			if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
			else mat?.dispose();
		});
	}
}
