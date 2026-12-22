/**
 * Built-in creatures and worlds. They are ordinary data, defined with the
 * same schema as any user-supplied definition, and are always shared as
 * self-contained URL segments (never as preset identifiers).
 */

import type { BodyDef, CreatureDef, HingeJointDef, WorldDef } from './types.ts';
import { normalizeCreature, normalizeWorld } from './definitions.ts';
import { DEG, dcos, dsin, round, type Vec3 } from '../shared/math.ts';

type BodyInput = Partial<BodyDef> & Pick<BodyDef, 'name' | 'shape' | 'size' | 'mass' | 'pos'>;
type HingeInput = Omit<HingeJointDef, 'type'>;

const r3 = (v: Vec3): Vec3 => [round(v[0]), round(v[1]), round(v[2])];
const hinge = (j: HingeInput) => ({ type: 'hinge' as const, ...j, at: r3(j.at), axis: r3(j.axis) });

// ----------------------------------------------------------------- Pebble

function pebble(): unknown {
	const bodies: BodyInput[] = [
		{
			name: 'torso',
			shape: 'box',
			size: [0.36, 0.12, 0.28],
			mass: 0.6,
			pos: [0, 0, 0],
			color: '#ff8a5c'
		}
	];
	const joints: unknown[] = [];
	const legs: [string, number, number][] = [
		['fl', 1, -1],
		['fr', 1, 1],
		['bl', -1, -1],
		['br', -1, 1]
	];
	for (const [id, sx, sz] of legs) {
		const x = 0.13 * sx;
		const z = 0.165 * sz;
		const thigh = bodies.length;
		bodies.push({
			name: `${id}_thigh`,
			shape: 'capsule',
			size: [0.03, 0.1],
			mass: 0.3,
			pos: [x, -0.11, z],
			color: '#ffb36b'
		});
		const shin = bodies.length;
		bodies.push({
			name: `${id}_shin`,
			shape: 'capsule',
			size: [0.025, 0.1],
			mass: 0.25,
			pos: [x, -0.235, z],
			color: '#ffd27a'
		});
		joints.push(
			hinge({
				name: `${id}_hip`,
				parent: 0,
				child: thigh,
				at: [x, -0.04, z],
				axis: [0, 0, 1],
				min: -45,
				max: 45,
				torque: 4,
				speed: 8,
				stiffness: 15,
				damping: 0.5
			}),
			hinge({
				name: `${id}_knee`,
				parent: thigh,
				child: shin,
				at: [x, -0.17, z],
				axis: [0, 0, 1],
				min: -50,
				max: 50,
				torque: 3,
				speed: 8,
				stiffness: 12.5,
				damping: 0.4
			})
		);
	}
	return {
		name: 'Pebble',
		bodies,
		joints,
		sensors: { c: [2, 4, 6, 8], r: [{ body: 0, from: [0.18, 0, 0], dir: [1, -0.3, 0], range: 2 }] },
		eyes: [
			{ body: 0, at: [0.18, 0.035, -0.065], radius: 0.035 },
			{ body: 0, at: [0.18, 0.035, 0.065], radius: 0.035 }
		]
	};
}

// ----------------------------------------------------------------- Tripod

function tripod(): unknown {
	const bodies: BodyInput[] = [
		{ name: 'core', shape: 'sphere', size: [0.13], mass: 0.8, pos: [0, 0, 0], color: '#6cc4ff' }
	];
	const joints: unknown[] = [];
	const headings = [90, 210, 330];
	headings.forEach((psi, k) => {
		const u: Vec3 = [round(dsin(psi * DEG)), 0, round(dcos(psi * DEG))];
		// Tangent axis perpendicular to the radial direction, horizontal.
		const t: Vec3 = [u[2], 0, -u[0]];
		const at = (d: number, y = 0): Vec3 => r3([u[0] * d, y, u[2] * d]);
		const thigh = bodies.length;
		bodies.push({
			name: `leg${k}_thigh`,
			shape: 'capsule',
			size: [0.03, 0.12],
			mass: 0.2,
			pos: at(0.215),
			rot: [90, psi, 0],
			color: '#8fd6ff'
		});
		const shin = bodies.length;
		bodies.push({
			name: `leg${k}_shin`,
			shape: 'capsule',
			size: [0.025, 0.16],
			mass: 0.18,
			pos: at(0.29, -0.105),
			color: '#c2ecff'
		});
		joints.push(
			hinge({
				name: `leg${k}_hip`,
				parent: 0,
				child: thigh,
				at: at(0.13),
				axis: [0, 1, 0],
				min: -40,
				max: 40,
				torque: 2.5,
				speed: 8,
				stiffness: 12.5,
				damping: 0.4
			}),
			hinge({
				name: `leg${k}_knee`,
				parent: thigh,
				child: shin,
				at: at(0.29),
				axis: t,
				min: -55,
				max: 55,
				torque: 3,
				speed: 8,
				stiffness: 12.5,
				damping: 0.4
			})
		);
	});
	return {
		name: 'Tripod',
		bodies,
		joints,
		sensors: { c: [2, 4, 6] },
		eyes: [
			{ body: 0, at: [0.105, 0.06, -0.045], radius: 0.032 },
			{ body: 0, at: [0.105, 0.06, 0.045], radius: 0.032 }
		]
	};
}

// ----------------------------------------------------------------- Noodle

function noodle(): unknown {
	const bodies: BodyInput[] = [
		{ name: 'head', shape: 'sphere', size: [0.075], mass: 0.3, pos: [0, 0, 0], color: '#b48cff' }
	];
	const joints: unknown[] = [];
	const segments = 5;
	for (let i = 1; i <= segments; i++) {
		const cx = round(-0.2 - (i - 1) * 0.24);
		bodies.push({
			name: `seg${i}`,
			shape: 'capsule',
			size: [0.06, 0.14],
			mass: 0.25,
			pos: [cx, -0.015, 0],
			rot: [0, 0, -90],
			color: i % 2 ? '#d1b6ff' : '#9f7bf0'
		});
		const at: Vec3 = i === 1 ? [-0.075, -0.015, 0] : [round(cx + 0.12), -0.015, 0];
		joints.push(
			hinge({
				name: `j${i}_${i % 2 ? 'yaw' : 'pitch'}`,
				parent: i - 1,
				child: i,
				at,
				axis: i % 2 ? [0, 1, 0] : [0, 0, 1],
				min: -50,
				max: 50,
				torque: 2,
				speed: 6,
				stiffness: 10,
				damping: 0.3
			})
		);
	}
	return {
		name: 'Noodle',
		bodies,
		joints,
		sensors: { c: [0, 1, 2, 3, 4, 5] },
		eyes: [
			{ body: 0, at: [0.05, 0.04, -0.035], radius: 0.028 },
			{ body: 0, at: [0.05, 0.04, 0.035], radius: 0.028 }
		]
	};
}

// ----------------------------------------------------------------- Hopper

function hopper(): unknown {
	const bodies: BodyInput[] = [
		{
			name: 'body',
			shape: 'box',
			size: [0.26, 0.2, 0.22],
			mass: 0.8,
			pos: [0, 0, 0],
			color: '#5cc9a7'
		}
	];
	const joints: unknown[] = [];
	for (const [id, side] of [
		['l', -1],
		['r', 1]
	] as const) {
		const z = 0.135 * side;
		const thigh = bodies.length;
		bodies.push(
			{
				name: `${id}_thigh`,
				shape: 'capsule',
				size: [0.035, 0.1],
				mass: 0.22,
				pos: [-0.02, -0.12, z],
				color: '#3fae8c'
			},
			{
				name: `${id}_shin`,
				shape: 'capsule',
				size: [0.026, 0.12],
				mass: 0.15,
				pos: [-0.02, -0.255, z],
				color: '#8fe3c8'
			},
			{
				name: `${id}_foot`,
				shape: 'box',
				size: [0.22, 0.035, 0.08],
				mass: 0.12,
				pos: [0.02, -0.35, z],
				color: '#2f7f68'
			}
		);
		const leg = (name: string, k: number, y: number, limit: number, torque: number) =>
			hinge({
				name: `${id}_${name}`,
				parent: k === 0 ? 0 : thigh + k - 1,
				child: thigh + k,
				at: [-0.02, y, z],
				axis: [0, 0, 1],
				min: -limit,
				max: limit,
				torque,
				speed: 14,
				stiffness: 80,
				damping: 1.2
			});
		joints.push(
			leg('hip', 0, -0.05, 60, 9),
			leg('knee', 1, -0.185, 70, 9),
			leg('ankle', 2, -0.335, 50, 6.3)
		);
	}
	const tail = bodies.length;
	const head = tail + 1;
	bodies.push(
		{
			name: 'tail',
			shape: 'capsule',
			size: [0.032, 0.26],
			mass: 0.15,
			pos: [-0.295, -0.02, 0],
			rot: [0, 0, -90],
			color: '#3fae8c'
		},
		{
			name: 'head',
			shape: 'sphere',
			size: [0.085],
			mass: 0.3,
			pos: [0.16, 0.15, 0],
			color: '#8fe3c8'
		}
	);
	joints.push(
		hinge({
			name: 'tail',
			parent: 0,
			child: tail,
			at: [-0.13, -0.02, 0],
			axis: [0, 0, 1],
			min: -50,
			max: 50,
			torque: 4,
			speed: 10,
			stiffness: 20,
			damping: 0.5
		}),
		{ type: 'fixed', name: 'neck', parent: 0, child: head, at: [0.11, 0.09, 0] }
	);
	return {
		name: 'Hopper',
		bodies,
		joints,
		sensors: {
			r: [{ body: 0, from: [0.13, 0, 0], dir: [1, -0.3, 0], range: 2 }],
			acc: true,
			load: [3, 6]
		},
		eyes: [
			{ body: head, at: [0.06, 0.03, -0.045], radius: 0.026 },
			{ body: head, at: [0.06, 0.03, 0.045], radius: 0.026 }
		]
	};
}

// ------------------------------------------------------------------ worlds

function flatSprint(): unknown {
	return { name: 'Flat Sprint' };
}

function uphillSprint(): unknown {
	return {
		name: 'Uphill Sprint',
		obstacles: [
			{ type: 'ramp', x: 1.5, length: 30, rise: 4.2, width: 8, top: 10, color: '#f4c27a' }
		],
		sky: '#ffd9c2'
	};
}

function obstacleCourse(): unknown {
	// Walls on both sides and behind, so the obstacles can't be walked around.
	const wall = (pos: Vec3, size: Vec3) => ({ type: 'box', pos, size, color: '#c9b8f0' });
	return {
		name: 'Obstacle Course',
		seed: 7,
		obstacles: [
			{ type: 'scatter', x0: 1.2, x1: 9, width: 4, count: 36 },
			{ type: 'steps', x: 10, count: 4, depth: 0.7, height: 0.04, width: 6, color: '#f7a9c4' },
			{ type: 'platform', x: 12.8, length: 3, height: 0.16, width: 6, color: '#f7a9c4' },
			wall([19, 0.2, -1.05], [42, 0.4, 0.1]),
			wall([19, 0.2, 1.05], [42, 0.4, 0.1]),
			wall([-2.05, 0.2, 0], [0.1, 0.4, 2.2])
		],
		ground: { color: '#a9e0c0' },
		sky: '#d6ccff'
	};
}

export interface Preset<T> {
	id: string;
	label: string;
	blurb: string;
	def: T;
}

export const CREATURES: Preset<CreatureDef>[] = [
	{
		id: 'pebble',
		label: 'Pebble',
		blurb: 'Quadruped, 8 actuators',
		def: normalizeCreature(pebble())
	},
	{
		id: 'tripod',
		label: 'Tripod',
		blurb: 'Three radial legs, 6 actuators',
		def: normalizeCreature(tripod())
	},
	{
		id: 'noodle',
		label: 'Noodle',
		blurb: 'Legless snake, 5 actuators',
		def: normalizeCreature(noodle())
	},
	{
		id: 'hopper',
		label: 'Hopper',
		blurb: 'Two-legged jumper that feels its landings, 7 actuators',
		def: normalizeCreature(hopper())
	}
];

export const WORLDS: Preset<WorldDef>[] = [
	{
		id: 'flat',
		label: 'Flat Sprint',
		blurb: 'Go as far as possible on flat ground',
		def: normalizeWorld(flatSprint())
	},
	{
		id: 'uphill',
		label: 'Uphill Sprint',
		blurb: 'An 8 degree slope',
		def: normalizeWorld(uphillSprint())
	},
	{
		id: 'course',
		label: 'Obstacle Course',
		blurb: 'Pebbles, steps and a ledge',
		def: normalizeWorld(obstacleCourse())
	}
];

export function creaturePreset(id: string): CreatureDef {
	const p = CREATURES.find((c) => c.id === id);
	if (!p) throw new Error(`unknown creature preset "${id}"`);
	return structuredClone(p.def);
}

export function worldPreset(id: string): WorldDef {
	const p = WORLDS.find((w) => w.id === id);
	if (!p) throw new Error(`unknown world preset "${id}"`);
	return structuredClone(p.def);
}
