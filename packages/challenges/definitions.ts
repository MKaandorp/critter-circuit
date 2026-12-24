/**
 * Schemas for worlds and creatures plus the semantic checks that a schema
 * alone cannot express (index ranges, joint tree structure, timing ratios).
 */

import { LIMITS } from '../shared/limits.ts';
import { qeulerDeg, qrotInv, vlen, vsub, type Vec3 } from '../shared/math.ts';
import type { BodyDef, CreatureDef, JointDef, WorldDef } from './types.ts';
import {
	ValidationError,
	bool,
	color,
	compact,
	int,
	list,
	normalize,
	num,
	obj,
	oneOf,
	tuple,
	union,
	type Field,
	type Spec
} from './schema.ts';

const L = LIMITS;
const coord = num(-1000, 1000);
const vec3 = tuple(coord, coord, coord);
const angle3 = tuple(num(-360, 360, 2), num(-360, 360, 2), num(-360, 360, 2));
const friction = num(0, L.maxFriction);
const restitution = num(0, 1);

// ------------------------------------------------------------------ world

const obstacleColor = '#c9b8f0';

export const worldSpec: Spec = obj([
	['gravity', num(0, 30), 9.81],
	['seed', int(0, 0xffffffff), 1],
	[
		'sim',
		obj([
			['physicsHz', int(L.minPhysicsHz, L.maxPhysicsHz), 120],
			['brainHz', int(L.minBrainHz, L.maxPhysicsHz), 30],
			['duration', num(0.5, L.maxDuration, 3), 10],
			['solverIterations', int(1, L.maxSolverIterations), 4],
			['pgsIterations', int(1, 4), 2]
		]),
		{ physicsHz: 120, brainHz: 30, duration: 10, solverIterations: 4, pgsIterations: 2 }
	],
	[
		'ground',
		obj([
			['friction', friction, 1],
			['restitution', restitution, 0],
			['gaps', list(tuple(coord, coord), 16), []],
			['color', color, '#9fd8a4']
		]),
		{ friction: 1, restitution: 0, gaps: [], color: '#9fd8a4' }
	],
	['start', tuple(coord, coord, coord, num(-360, 360, 2)), [0, 0, 0, 0]],
	[
		'objective',
		union('type', { forward: [['heading', num(-360, 360, 2), 0]] }),
		{ type: 'forward', heading: 0 }
	],
	[
		'obstacles',
		list(
			union('type', {
				box: [
					['pos', vec3],
					['size', tuple(num(0.01, 200), num(0.01, 200), num(0.01, 200))],
					['rot', angle3, [0, 0, 0]],
					['friction', friction, 1],
					['restitution', restitution, 0],
					['color', color, obstacleColor]
				],
				ramp: [
					['x', coord],
					['length', num(0.1, 500)],
					['rise', num(-100, 100)],
					['width', num(0.1, 200), 6],
					['top', num(0, 500), 5],
					['friction', friction, 1],
					['color', color, obstacleColor]
				],
				platform: [
					['x', coord],
					['length', num(0.1, 500)],
					['height', num(0.01, 100)],
					['width', num(0.1, 200), 6],
					['friction', friction, 1],
					['color', color, obstacleColor]
				],
				steps: [
					['x', coord],
					['count', int(1, 64)],
					['depth', num(0.05, 50)],
					['height', num(0.005, 5)],
					['width', num(0.1, 200), 6],
					['friction', friction, 1],
					['color', color, obstacleColor]
				],
				scatter: [
					['x0', coord],
					['x1', coord],
					['width', num(0.1, 200), 4],
					['count', int(1, 128)],
					['size', tuple(num(0.01, 5), num(0.01, 5)), [0.08, 0.25]],
					['height', tuple(num(0.005, 5), num(0.005, 5)), [0.02, 0.08]],
					['color', color, obstacleColor]
				]
			}),
			L.maxObstacles
		),
		[]
	],
	['sky', color, '#bfe3ff']
]);

export function normalizeWorld(input: unknown): WorldDef {
	const w = normalize(worldSpec, input, 'world') as WorldDef;
	if (w.sim.physicsHz % w.sim.brainHz !== 0) {
		throw new ValidationError(
			'world.sim.brainHz',
			`must divide physicsHz (${w.sim.physicsHz}) exactly`
		);
	}
	w.ground.gaps.forEach(([a, b], i) => {
		if (!(b > a))
			throw new ValidationError(
				`world.ground.gaps[${i}]`,
				'gap end must be greater than gap start'
			);
	});
	w.obstacles.forEach((o, i) => {
		const p = `world.obstacles[${i}]`;
		if (o.type === 'scatter') {
			if (!(o.x1 > o.x0)) throw new ValidationError(p, 'x1 must be greater than x0');
			if (o.size[1] < o.size[0]) throw new ValidationError(`${p}.size`, 'max must be >= min');
			if (o.height[1] < o.height[0]) throw new ValidationError(`${p}.height`, 'max must be >= min');
		}
	});
	return w;
}

export function compactWorld(w: WorldDef): unknown {
	return compact(worldSpec, w);
}

// --------------------------------------------------------------- creature

const size = num(L.minSize, L.maxSize);

export const creatureSpec: Spec = obj([
	[
		'bodies',
		list(
			obj([
				['shape', oneOf('box', 'sphere', 'capsule')],
				['size', list(size, 3, 1)],
				['mass', num(L.minMass, L.maxMass)],
				['pos', vec3],
				['rot', angle3, [0, 0, 0]],
				['friction', friction, 0.9],
				['restitution', restitution, 0.05],
				['color', color, '#ff9e5e']
			]),
			L.maxBodies,
			1
		)
	],
	[
		'joints',
		list(
			union('type', {
				hinge: [
					['parent', int(0, L.maxBodies - 1)],
					['child', int(0, L.maxBodies - 1)],
					['at', vec3],
					['axis', vec3],
					['min', num(-179, 0, 2)],
					['max', num(0, 179, 2)],
					['torque', num(0.001, L.maxTorque, 3)],
					['speed', num(0.1, L.maxJointSpeed, 3)],
					['stiffness', num(0.01, L.maxStiffness, 3)],
					['damping', num(0, L.maxDamping, 3)]
				] satisfies Field[],
				fixed: [
					['parent', int(0, L.maxBodies - 1)],
					['child', int(0, L.maxBodies - 1)],
					['at', vec3]
				]
			}),
			L.maxJoints
		),
		[]
	],
	[
		'sensors',
		obj([
			['a', bool, true],
			['v', bool, true],
			['c', list(int(0, L.maxBodies - 1), L.maxBodies), []],
			['g', bool, true],
			['w', bool, true],
			['d', bool, true],
			[
				'r',
				list(
					obj([
						['body', int(0, L.maxBodies - 1)],
						['from', vec3, [0, 0, 0]],
						['dir', vec3],
						['range', num(0.05, 20)]
					]),
					L.maxRaySensors
				),
				[]
			],
			['acc', bool, false],
			['load', list(int(0, L.maxBodies - 1), L.maxBodies), []]
		]),
		{ a: true, v: true, c: [], g: true, w: true, d: true, r: [], acc: false, load: [] }
	],
	[
		'eyes',
		list(
			obj([
				['body', int(0, L.maxBodies - 1)],
				['at', vec3],
				['radius', num(0.005, 0.5)]
			]),
			L.maxEyes
		),
		[]
	]
]);

function sizeArity(b: BodyDef): number {
	return b.shape === 'box' ? 3 : b.shape === 'sphere' ? 1 : 2;
}

/** Half extents of a body's local bounding box. */
export function bodyHalfExtents(b: BodyDef): Vec3 {
	if (b.shape === 'box') return [b.size[0] / 2, b.size[1] / 2, b.size[2] / 2];
	if (b.shape === 'sphere') return [b.size[0], b.size[0], b.size[0]];
	return [b.size[0], b.size[1] / 2 + b.size[0], b.size[0]];
}

/** Distance from a point (in body-local coordinates) to the body's surface; <= 0 inside. */
export function pointShapeDistance(b: BodyDef, p: Vec3): number {
	if (b.shape === 'sphere') return vlen(p) - b.size[0];
	if (b.shape === 'capsule') {
		const h = b.size[1] / 2;
		const y = Math.max(-h, Math.min(h, p[1]));
		return vlen([p[0], p[1] - y, p[2]]) - b.size[0];
	}
	const he = bodyHalfExtents(b);
	const q: Vec3 = [Math.abs(p[0]) - he[0], Math.abs(p[1]) - he[1], Math.abs(p[2]) - he[2]];
	const outside = vlen([Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)]);
	return outside + Math.min(Math.max(q[0], q[1], q[2]), 0);
}

/** Maximum distance a joint anchor may lie outside each connected body (metres). */
export const ANCHOR_TOLERANCE = 0.03;

/** Creatures contain no text by their author, so bodies are known by their index. */
export const bodyLabel = (index: number) => `body ${index}`;

/** As in "body 0 -> body 3". */
export const jointLabel = (j: Pick<JointDef, 'parent' | 'child'>) =>
	`${bodyLabel(j.parent)} -> ${bodyLabel(j.child)}`;

/** Version 1 had names for bodies and joints. They are ignored: see "Text" in docs/challenge-format.md. */
function withoutNames(input: unknown): unknown {
	if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
	const creature: Record<string, unknown> = { ...input };
	for (const key of ['bodies', 'joints']) {
		const parts = creature[key];
		if (!Array.isArray(parts)) continue;
		creature[key] = parts.map((part: unknown) => {
			if (typeof part !== 'object' || part === null || Array.isArray(part)) return part;
			const rest: Record<string, unknown> = { ...part };
			delete rest.name;
			return rest;
		});
	}
	return creature;
}

export function normalizeCreature(input: unknown): CreatureDef {
	const c = normalize(creatureSpec, withoutNames(input), 'creature') as CreatureDef;
	const n = c.bodies.length;
	c.bodies.forEach((b, i) => {
		const p = `creature.bodies[${i}]`;
		if (b.size.length !== sizeArity(b)) {
			throw new ValidationError(
				`${p}.size`,
				`${b.shape} needs ${sizeArity(b)} size value(s): ${
					b.shape === 'box' ? '[x, y, z]' : b.shape === 'sphere' ? '[radius]' : '[radius, length]'
				}`
			);
		}
	});

	const parentOf = new Array<number>(n).fill(-1);
	c.joints.forEach((j, i) => {
		const p = `creature.joints[${i}]`;
		if (j.parent >= n)
			throw new ValidationError(`${p}.parent`, `body index ${j.parent} does not exist`);
		if (j.child >= n)
			throw new ValidationError(`${p}.child`, `body index ${j.child} does not exist`);
		if (j.parent === j.child) throw new ValidationError(p, 'parent and child must differ');
		if (j.child === 0)
			throw new ValidationError(`${p}.child`, 'the root body (index 0) cannot be a child');
		if (parentOf[j.child] !== -1) {
			throw new ValidationError(
				`${p}.child`,
				`body ${j.child} already has a parent joint (joints must form a tree)`
			);
		}
		parentOf[j.child] = j.parent;
		if (j.type === 'hinge') {
			if (vlen(j.axis) < 1e-6) throw new ValidationError(`${p}.axis`, 'axis must be non-zero');
			if (j.min > j.max) throw new ValidationError(p, 'min must be <= max');
		}
		for (const which of ['parent', 'child'] as const) {
			const b = c.bodies[j[which]];
			const local = qrotInv(qeulerDeg(b.rot), vsub(j.at, b.pos));
			const d = pointShapeDistance(b, local);
			if (d > ANCHOR_TOLERANCE) {
				throw new ValidationError(
					`${p}.at`,
					`anchor is ${d.toFixed(3)} m away from the ${which}, ${bodyLabel(j[which])} (max ${ANCHOR_TOLERANCE} m)`
				);
			}
		}
	});
	// Every body must be connected to the root.
	for (let i = 1; i < n; i++) {
		let k = i;
		let guard = 0;
		while (k !== 0) {
			k = parentOf[k];
			if (k === -1)
				throw new ValidationError(
					`creature.bodies[${i}]`,
					`${bodyLabel(i)} is not connected to the root body`
				);
			if (++guard > n) throw new ValidationError('creature.joints', 'joints contain a cycle');
		}
	}
	c.sensors.c.forEach((b, i) => {
		if (b >= n)
			throw new ValidationError(`creature.sensors.c[${i}]`, `body index ${b} does not exist`);
	});
	c.sensors.load.forEach((b, i) => {
		if (b >= c.bodies.length)
			throw new ValidationError(`creature.sensors.load[${i}]`, `body index ${b} does not exist`);
	});
	c.sensors.r.forEach((r, i) => {
		if (r.body >= n)
			throw new ValidationError(
				`creature.sensors.r[${i}].body`,
				`body index ${r.body} does not exist`
			);
		if (vlen(r.dir) < 1e-6)
			throw new ValidationError(`creature.sensors.r[${i}].dir`, 'direction must be non-zero');
	});
	c.eyes.forEach((e, i) => {
		if (e.body >= n)
			throw new ValidationError(`creature.eyes[${i}].body`, `body index ${e.body} does not exist`);
	});
	return c;
}

export function compactCreature(c: CreatureDef): unknown {
	return compact(creatureSpec, c);
}

export function canonicalWorld(w: WorldDef): string {
	return JSON.stringify(compactWorld(w));
}

export function canonicalCreature(c: CreatureDef): string {
	return JSON.stringify(compactCreature(c));
}
