import { describe, expect, it } from 'vitest';
import {
	creaturePreset,
	normalizeCreature,
	normalizeWorld,
	worldPreset
} from '../challenges/index.ts';
import { evaluateBrain } from './index.ts';

const flat = worldPreset('flat');
const STAND = 'function think() { return []; }';
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('load and acceleration sensors', () => {
	it.each([1, 4, 8])(
		'measures body weight when standing still (%i solver iterations)',
		async (solverIterations) => {
			const creature = creaturePreset('quadruped');
			// Every body: with 1 solver iteration The quadruped sags onto its belly.
			creature.sensors.load = creature.bodies.map((_, i) => i);
			creature.sensors.acc = true;
			const world = normalizeWorld({ sim: { solverIterations, duration: 3 } });
			const t = (await evaluateBrain({ world, creature }, STAND, { telemetry: true })).telemetry!;
			const weight = sum(creature.bodies.map((b) => b.mass)) * world.gravity;
			const settled = t.loads!.slice(30).map(sum);
			expect(sum(settled) / settled.length).toBeCloseTo(weight, 0);
			const speedChange = sum(t.acc!.slice(30).map((a) => a[1])) / settled.length;
			expect(speedChange).toBeCloseTo(0, 1);
		}
	);

	it('feels free fall, then the landing', async () => {
		const r = await evaluateBrain({ world: flat, creature: creaturePreset('biped') }, STAND, {
			telemetry: true
		});
		const { acc, loads } = r.telemetry!;
		expect(acc![0]).toEqual([0, 0, 0]);
		expect(acc![1][1]).toBeCloseTo(-9.81, 1); // spawns 1 cm above the ground
		expect(sum(loads![1])).toBe(0);
		expect(Math.max(...loads!.slice(2, 6).map(sum))).toBeGreaterThan(20);
	});

	it('gives brains the values, and only when the creature has the sensors', async () => {
		const probe =
			'function init(c) { console.log(JSON.stringify([c.sensors.acc, c.sensors.load])); } function think(s) { if (!s.t) console.log(JSON.stringify([s.acc, s.load])); return []; }';
		const biped = await evaluateBrain({ world: flat, creature: creaturePreset('biped') }, probe);
		expect(biped.logs.join()).toContain('[true,["l_foot","r_foot"]]');
		expect(biped.logs.join()).toContain('[[0,0,0],[0,0]]');
		const quadruped = await evaluateBrain(
			{ world: flat, creature: creaturePreset('quadruped') },
			probe
		);
		expect(quadruped.logs.join()).not.toMatch(/true|foot|0,0/);
	});

	it('does not disturb the physics', async () => {
		const plain = creaturePreset('quadruped');
		const sensing = normalizeCreature({
			...plain,
			sensors: { ...plain.sensors, acc: true, load: [2, 4, 6, 8] }
		});
		const brain =
			'function think(s) { var o = []; for (var i = 0; i < 8; i++) o.push(Math.sin(s.t * 6 + i)); return o; }';
		const a = await evaluateBrain({ world: flat, creature: plain }, brain);
		const b = await evaluateBrain({ world: flat, creature: sensing }, brain);
		expect(b.score).toBe(a.score);
	});
});

describe('Obstacle Course walls', () => {
	it('keep a creature that heads sideways on the course', async () => {
		const run = async (obstacles: unknown[]) => {
			const course = worldPreset('course');
			const world = normalizeWorld({ ...course, obstacles, start: [0, 0, 0, 90] });
			// Hops along its own heading: squat, push, fly.
			const brain = `var P = [0.727, 0.726, 0.211, 0.927, -0.003, 0.096, 0.485, 0.2, -0.453, 0.871, 0.31, 0.739], D = [0.22, 0.079, 0.194], q = 0, m = 0;
				function think(s) {
					if (s.t - q > D[m]) { m = (m + 1) % 3; q = s.t; }
					var k = m * 4, h = P[k] - 0.657 * s.g[0] - 0.166 * s.w[2];
					return [h, P[k + 1], P[k + 2], h, P[k + 1], P[k + 2], P[k + 3]];
				}`;
			const r = await evaluateBrain({ world, creature: creaturePreset('biped') }, brain);
			return Math.abs(r.lateralDisplacement);
		};
		const { obstacles } = worldPreset('course');
		expect(await run(obstacles.filter((o) => o.type !== 'box'))).toBeGreaterThan(1.05);
		expect(await run(obstacles)).toBeLessThan(1.05);
	});
});
