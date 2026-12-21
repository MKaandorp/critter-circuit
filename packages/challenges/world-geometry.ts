/**
 * Expands a world definition into a flat list of static boxes. The physics
 * engine and the renderer both consume this list, so what you see is exactly
 * what the creature collides with.
 */

import { LIMITS } from '../shared/limits.ts';
import {
	DEG,
	datan2,
	mulberry32,
	qeulerDeg,
	qrot,
	round,
	type Quat,
	type Vec3
} from '../shared/math.ts';
import { ValidationError } from './schema.ts';
import type { WorldDef } from './types.ts';

export interface StaticBox {
	/** Centre position. */
	pos: Vec3;
	/** Half extents. */
	half: Vec3;
	rot: Quat;
	friction: number;
	restitution: number;
	color: string;
	kind: 'ground' | 'pit' | 'obstacle';
}

/** Extent of the ground slab along X and Z. */
export const GROUND_X: [number, number] = [-30, 150];
export const GROUND_HALF_Z = 40;
const GROUND_THICKNESS = 1;
export const PIT_DEPTH = 2;

export function buildStaticBoxes(world: WorldDef): StaticBox[] {
	const boxes: StaticBox[] = [];
	const g = world.ground;
	const identity: Quat = [0, 0, 0, 1];

	// Ground slab, split around gaps.
	const gaps = [...g.gaps].sort((a, b) => a[0] - b[0]);
	let x = GROUND_X[0];
	const segments: [number, number][] = [];
	for (const [a, b] of gaps) {
		if (a > x) segments.push([x, Math.min(a, GROUND_X[1])]);
		x = Math.max(x, b);
	}
	if (x < GROUND_X[1]) segments.push([x, GROUND_X[1]]);
	for (const [a, b] of segments) {
		boxes.push({
			pos: [(a + b) / 2, -GROUND_THICKNESS / 2, 0],
			half: [(b - a) / 2, GROUND_THICKNESS / 2, GROUND_HALF_Z],
			rot: identity,
			friction: g.friction,
			restitution: g.restitution,
			color: g.color,
			kind: 'ground'
		});
	}
	if (gaps.length > 0) {
		// Pit floor below the gaps so creatures do not fall forever.
		boxes.push({
			pos: [(GROUND_X[0] + GROUND_X[1]) / 2, -PIT_DEPTH - 0.5, 0],
			half: [(GROUND_X[1] - GROUND_X[0]) / 2, 0.5, GROUND_HALF_Z],
			rot: identity,
			friction: g.friction,
			restitution: g.restitution,
			color: '#6b7f8f',
			kind: 'pit'
		});
	}

	const rand = mulberry32(world.seed);
	for (const o of world.obstacles) {
		switch (o.type) {
			case 'box':
				boxes.push({
					pos: o.pos,
					half: [o.size[0] / 2, o.size[1] / 2, o.size[2] / 2],
					rot: qeulerDeg(o.rot),
					friction: o.friction,
					restitution: o.restitution,
					color: o.color,
					kind: 'obstacle'
				});
				break;
			case 'ramp': {
				const thick = 0.4;
				const slope = datan2(o.rise, o.length);
				const hyp = Math.sqrt(o.length * o.length + o.rise * o.rise);
				const rot = qeulerDeg([0, 0, slope / DEG]);
				// Top surface runs from (x, 0) to (x + length, rise); the box centre sits
				// half a thickness below the surface midpoint, along the surface normal.
				const nx = -o.rise / hyp;
				const ny = o.length / hyp;
				boxes.push({
					pos: [o.x + o.length / 2 - (nx * thick) / 2, o.rise / 2 - (ny * thick) / 2, 0],
					half: [hyp / 2, thick / 2, o.width / 2],
					rot,
					friction: o.friction,
					restitution: 0,
					color: o.color,
					kind: 'obstacle'
				});
				if (o.top > 0 && o.rise > 0) {
					boxes.push({
						pos: [o.x + o.length + o.top / 2, o.rise / 2, 0],
						half: [o.top / 2, o.rise / 2, o.width / 2],
						rot: identity,
						friction: o.friction,
						restitution: 0,
						color: o.color,
						kind: 'obstacle'
					});
				}
				break;
			}
			case 'platform':
				boxes.push({
					pos: [o.x + o.length / 2, o.height / 2, 0],
					half: [o.length / 2, o.height / 2, o.width / 2],
					rot: identity,
					friction: o.friction,
					restitution: 0,
					color: o.color,
					kind: 'obstacle'
				});
				break;
			case 'steps':
				for (let i = 0; i < o.count; i++) {
					const h = o.height * (i + 1);
					boxes.push({
						pos: [o.x + o.depth * (i + 0.5), h / 2, 0],
						half: [o.depth / 2, h / 2, o.width / 2],
						rot: identity,
						friction: o.friction,
						restitution: 0,
						color: o.color,
						kind: 'obstacle'
					});
				}
				break;
			case 'scatter':
				for (let i = 0; i < o.count; i++) {
					const sx = round(o.size[0] + rand() * (o.size[1] - o.size[0]));
					const sz = round(o.size[0] + rand() * (o.size[1] - o.size[0]));
					const sy = round(o.height[0] + rand() * (o.height[1] - o.height[0]));
					const px = round(o.x0 + rand() * (o.x1 - o.x0));
					const pz = round((rand() - 0.5) * o.width);
					const yaw = round(rand() * 90, 2);
					boxes.push({
						pos: [px, sy / 2, pz],
						half: [sx / 2, sy / 2, sz / 2],
						rot: qeulerDeg([0, yaw, 0]),
						friction: 1,
						restitution: 0,
						color: o.color,
						kind: 'obstacle'
					});
				}
				break;
		}
	}
	if (boxes.length > LIMITS.maxStaticBoxes) {
		throw new ValidationError(
			'world.obstacles',
			`expands to ${boxes.length} static boxes (max ${LIMITS.maxStaticBoxes})`
		);
	}
	return boxes;
}

/** Unit vector of the objective's forward direction in world coordinates. */
export function forwardUnit(world: WorldDef): Vec3 {
	return qrot(qeulerDeg([0, world.objective.heading, 0]), [1, 0, 0]);
}
