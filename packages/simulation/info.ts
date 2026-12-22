/**
 * Describes a challenge in brain-API terms. This object is passed to the
 * brain's init(creature) and is also the core of `creature inspect`.
 */

import { DEG, round } from '../shared/math.ts';
import type { Challenge } from '../challenges/index.ts';

export function creatureInfo(challenge: Challenge) {
	const { world: w, creature: c } = challenge;
	const hinges = c.joints.filter((j) => j.type === 'hinge');
	const s = c.sensors;
	return {
		name: c.name,
		bodies: c.bodies.map((b, i) => ({
			index: i,
			name: b.name,
			shape: b.shape,
			size: b.size,
			mass: b.mass
		})),
		actuators: hinges.map((j, i) => ({
			index: i,
			name: j.name,
			parent: c.bodies[j.parent].name,
			child: c.bodies[j.child].name,
			axis: j.axis,
			min: round(j.min * DEG, 6),
			max: round(j.max * DEG, 6),
			maxTorque: j.torque,
			maxSpeed: j.speed
		})),
		sensors: {
			a: s.a ? hinges.length : 0,
			v: s.v ? hinges.length : 0,
			c: s.c.map((i) => c.bodies[i].name),
			g: s.g,
			w: s.w,
			d: s.d,
			r: s.r.map((r) => ({
				body: c.bodies[r.body].name,
				from: r.from,
				dir: r.dir,
				range: r.range
			})),
			// Only when present: brains for older creatures must keep seeing the same object.
			...(s.acc ? { acc: true } : {}),
			...(s.load.length ? { load: s.load.map((i) => c.bodies[i].name) } : {})
		},
		brainHz: w.sim.brainHz,
		dt: 1 / w.sim.brainHz,
		duration: w.sim.duration,
		objective: w.objective
	};
}

export type CreatureInfo = ReturnType<typeof creatureInfo>;
