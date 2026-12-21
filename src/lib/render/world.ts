/**
 * Three.js representation of a world: exactly the static boxes the physics
 * engine collides with, plus purely decorative distance markings.
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
	buildStaticBoxes,
	forwardUnit,
	type WorldDef
} from '../../../packages/challenges/index.ts';

function labelTexture(text: string, color = '#3a3550'): THREE.CanvasTexture {
	const c = document.createElement('canvas');
	c.width = 128;
	c.height = 64;
	const g = c.getContext('2d')!;
	g.font = '600 40px ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.fillStyle = color;
	g.fillText(text, 64, 34);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 4;
	return t;
}

export class WorldView {
	readonly group = new THREE.Group();
	private disposables: { dispose(): void }[] = [];
	private raycastTargets: THREE.Object3D[] = [];

	constructor(world: WorldDef) {
		const boxes = buildStaticBoxes(world);
		for (const b of boxes) {
			const w = b.half[0] * 2;
			const h = b.half[1] * 2;
			const d = b.half[2] * 2;
			const geo =
				b.kind === 'obstacle' && Math.min(w, h, d) > 0.02
					? new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.15)
					: new THREE.BoxGeometry(w, h, d);
			const mat = new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.9, metalness: 0 });
			const mesh = new THREE.Mesh(geo, mat);
			mesh.position.set(b.pos[0], b.pos[1], b.pos[2]);
			mesh.quaternion.set(b.rot[0], b.rot[1], b.rot[2], b.rot[3]);
			mesh.receiveShadow = true;
			mesh.castShadow = b.kind === 'obstacle';
			this.group.add(mesh);
			this.raycastTargets.push(mesh);
			this.disposables.push(geo, mat);
		}
		this.group.updateMatrixWorld(true);
		this.addMarkers(world);
	}

	/** Height of the top surface at (x, z), found by raycasting the visual boxes. */
	surfaceY(x: number, z: number): number {
		const ray = new THREE.Raycaster(
			new THREE.Vector3(x, 50, z),
			new THREE.Vector3(0, -1, 0),
			0,
			100
		);
		const hit = ray.intersectObjects(this.raycastTargets, false)[0];
		return hit ? hit.point.y : 0;
	}

	private addMarkers(world: WorldDef) {
		const f = forwardUnit(world);
		const [sx, , sz] = world.start;
		const right = new THREE.Vector3(-f[2], 0, f[0]);
		const fwd = new THREE.Vector3(f[0], 0, f[2]);
		const yaw = Math.atan2(-f[2], f[0]);
		const lineMat = new THREE.MeshBasicMaterial({
			color: '#ffffff',
			transparent: true,
			opacity: 0.55
		});
		const majorMat = new THREE.MeshBasicMaterial({
			color: '#ffffff',
			transparent: true,
			opacity: 0.9
		});
		const startMat = new THREE.MeshBasicMaterial({ color: '#ff6f91' });
		this.disposables.push(lineMat, majorMat, startMat);
		const halfWidth = 1.6;
		for (let m = -3; m <= 40; m++) {
			const major = m % 5 === 0;
			const center = new THREE.Vector3(sx, 0, sz).addScaledVector(fwd, m);
			const y = this.surfaceY(center.x, center.z) + 0.004;
			const geo = new THREE.PlaneGeometry(m === 0 ? 0.06 : major ? 0.035 : 0.018, halfWidth * 2);
			const mesh = new THREE.Mesh(geo, m === 0 ? startMat : major ? majorMat : lineMat);
			mesh.rotation.set(-Math.PI / 2, 0, yaw, 'YXZ');
			mesh.rotation.order = 'YXZ';
			mesh.rotation.y = yaw;
			mesh.rotation.x = -Math.PI / 2;
			mesh.position.set(center.x, y, center.z);
			this.group.add(mesh);
			this.disposables.push(geo);
			if (m >= 0 && (major || m < 5)) {
				const tex = labelTexture(`${m} m`, m === 0 ? '#e0446c' : '#3a3550');
				const sm = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
				const sprite = new THREE.Sprite(sm);
				sprite.scale.set(0.5, 0.25, 1);
				const p = center.clone().addScaledVector(right, -halfWidth - 0.35);
				sprite.position.set(p.x, this.surfaceY(p.x, p.z) + 0.16, p.z);
				this.group.add(sprite);
				this.disposables.push(tex, sm);
			}
		}
	}

	dispose() {
		for (const d of this.disposables) d.dispose();
	}
}
