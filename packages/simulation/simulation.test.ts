import { describe, expect, it } from 'vitest';
import {
	CREATURES,
	WORLDS,
	creaturePreset,
	normalizeWorld,
	worldPreset,
	type Challenge
} from '../challenges/index.ts';
import { createEvaluator } from './index.ts';

const challenge = (w = 'flat', c = 'quadruped'): Challenge => ({
	world: worldPreset(w),
	creature: creaturePreset(c)
});
const STILL = 'function think(s) { return []; }';
const sine = (n: number) =>
	`function think(s) { var o = []; for (var i = 0; i < ${n}; i++) o.push(Math.sin(s.t * 7 + i * 1.1)); return o; }`;

describe('determinism', () => {
	it('produces bit-identical results and replays for repeated evaluations', async () => {
		const ev = await createEvaluator(challenge());
		const a = await ev.evaluate(sine(8), { replay: true, telemetry: true });
		const b = await ev.evaluate(sine(8), { replay: true, telemetry: true });
		expect(a.score).toBe(b.score);
		expect(a.telemetry).toEqual(b.telemetry);
		expect(Buffer.from(a.replay!.data.buffer).equals(Buffer.from(b.replay!.data.buffer))).toBe(
			true
		);
	});

	it('is unaffected by recording options (rendering data never influences physics)', async () => {
		const ev = await createEvaluator(challenge('course', 'tripod'));
		const plain = await ev.evaluate(sine(6));
		const recorded = await ev.evaluate(sine(6), { replay: true, telemetry: true, replayEvery: 1 });
		expect(recorded.score).toBe(plain.score);
	});

	it('uses seeded randomness reproducibly', async () => {
		const src =
			'function think(s) { var o = []; for (var i = 0; i < 8; i++) o.push(Math.random() * 2 - 1); return o; }';
		const ev = await createEvaluator(challenge());
		expect((await ev.evaluate(src)).score).toBe((await ev.evaluate(src)).score);
	});
});

describe('controller isolation', () => {
	it('resets brain memory at the start of every evaluation', async () => {
		// A brain that would behave differently if state leaked between runs.
		const src =
			'var calls = 0; function think(s) { calls++; var x = calls > 300 ? 1 : Math.sin(s.t * 6); return [x, x, -x, -x, x, x, -x, -x]; }';
		const ev = await createEvaluator(challenge());
		const results = await ev.evaluateBatch([src, src, src]);
		expect(new Set(results.map((r) => r.score)).size).toBe(1);
		expect(results[0].brainCalls).toBe(300);
	});
});

describe('physics plausibility', () => {
	it('keeps stationary creatures in place on flat ground', async () => {
		for (const c of CREATURES) {
			const ev = await createEvaluator({ world: worldPreset('flat'), creature: c.def });
			const r = await ev.evaluate(STILL);
			expect(Math.abs(r.score), c.id).toBeLessThan(0.02);
			expect(Math.abs(r.lateralDisplacement), c.id).toBeLessThan(0.05);
			expect(r.maxHeightGain, c.id).toBeLessThan(0.01);
		}
	});

	it('turns motor commands into bounded, physically plausible motion', async () => {
		for (const c of CREATURES) {
			const ev = await createEvaluator({ world: worldPreset('flat'), creature: c.def });
			const r = await ev.evaluate(sine(c.def.joints.length));
			expect(r.distanceTraveled, c.id).toBeGreaterThan(0.05);
			expect(r.maximumSpeed, c.id).toBeLessThan(3);
			expect(r.maxHeightGain, c.id).toBeLessThan(0.5);
		}
	});

	it('runs every built-in challenge', async () => {
		for (const w of WORLDS) {
			const ev = await createEvaluator({ world: w.def, creature: creaturePreset('quadruped') });
			const r = await ev.evaluate(sine(8));
			expect(r.status).toBe('ok');
			expect(Number.isFinite(r.score)).toBe(true);
		}
	});
});

describe('sensors and actuators', () => {
	it('provides sensors in documented order and shape', async () => {
		const ev = await createEvaluator(challenge());
		const r = await ev.evaluate(
			'function think(s) { if (s.t === 0) console.log(JSON.stringify(s)); return []; }'
		);
		const state = JSON.parse(r.logs[0].replace(/^\[t=[^\]]*\] /, ''));
		expect(Object.keys(state)).toEqual(['t', 'dt', 'a', 'v', 'c', 'g', 'w', 'd', 'r']);
		expect(state.a).toHaveLength(8);
		expect(state.c).toHaveLength(4);
		expect(state.g).toEqual([0, -1, 0]);
		expect(state.d).toEqual([1, 0, 0]);
		expect(state.dt).toBeCloseTo(1 / 30, 12);
	});

	it('maps each command to the matching actuator', async () => {
		const ev = await createEvaluator(challenge());
		for (const k of [0, 3, 6]) {
			const cmd = Array.from({ length: 8 }, (_, i) => (i === k ? 1 : 0));
			const r = await ev.evaluate(`function think(s) { return ${JSON.stringify(cmd)}; }`, {
				telemetry: true
			});
			const angles = r.telemetry!.angles.at(-1)!;
			const max =
				ev.challenge.creature.joints[k].type === 'hinge'
					? (ev.challenge.creature.joints[k] as { max: number }).max
					: 0;
			angles.forEach((a, i) => {
				if (i === k) expect(a).toBeGreaterThan(((max * Math.PI) / 180) * 0.5);
				else expect(Math.abs(a)).toBeLessThan(0.35);
			});
		}
	});

	it('reports contacts once feet touch the ground', async () => {
		const ev = await createEvaluator(challenge());
		const r = await ev.evaluate(STILL, { telemetry: true });
		expect(r.telemetry!.contacts[0]).toEqual([0, 0, 0, 0]);
		expect(r.telemetry!.contacts.at(-1)).toEqual([1, 1, 1, 1]);
	});
});

describe('scoring and replay', () => {
	it('computes the score from the mass-weighted centre of mass', async () => {
		const c = challenge();
		const ev = await createEvaluator(c);
		const r = await ev.evaluate(sine(8), { replay: true });
		const rep = r.replay!;
		const masses = c.creature.bodies.map((b) => b.mass);
		const total = masses.reduce((a, b) => a + b, 0);
		const comX = (f: number) =>
			masses.reduce((acc, m, i) => acc + m * rep.data[(f * rep.bodies + i) * 7], 0) / total;
		expect(comX(rep.frames - 1) - comX(0)).toBeCloseTo(r.score, 5);
		expect(rep.progress[rep.frames - 1]).toBeCloseTo(r.score, 5);
		expect(rep.frames).toBe(601);
	});

	it('does not reward moving in the wrong direction', async () => {
		const w = normalizeWorld({ objective: { type: 'forward', heading: 180 } });
		const forward = await (await createEvaluator(challenge())).evaluate(sine(8));
		const backward = await (
			await createEvaluator({ world: w, creature: creaturePreset('quadruped') })
		).evaluate(sine(8));
		expect(backward.score).toBeCloseTo(-forward.score, 5);
	});
});

describe('brain failures during simulation', () => {
	it('fails cleanly on syntax errors', async () => {
		const r = await (await createEvaluator(challenge())).evaluate('function think( {');
		expect(r.status).toBe('brain-error');
		expect(r.error?.kind).toBe('syntax');
		expect(r.error?.t).toBeNull();
	});

	it('zeroes commands after a runtime fault and reports the time', async () => {
		const r = await (
			await createEvaluator(challenge())
		).evaluate(
			'function think(s) { if (s.t > 1) throw new Error("x"); return [1,1,1,1,1,1,1,1]; }'
		);
		expect(r.status).toBe('brain-fault');
		expect(r.error?.t).toBeCloseTo(31 / 30, 9);
		expect(r.brainCalls).toBe(31);
	});

	it('stops runaway brains via the deterministic budget', async () => {
		const r = await (
			await createEvaluator(challenge())
		).evaluate('function think(s) { if (s.t > 2) for(;;){} return []; }');
		expect(r.status).toBe('brain-fault');
		expect(r.error?.kind).toBe('budget');
	});
});

describe('validation before simulation', () => {
	it('rejects creatures that intersect at spawn', async () => {
		const c = creaturePreset('quadruped');
		c.bodies[2].pos = [0.13, -0.11, 0.165]; // fl_shin moved into fr_thigh
		await expect(createEvaluator({ world: worldPreset('flat'), creature: c })).rejects.toThrow(
			/overlap|spawns|anchor/
		);
	});

	it('rejects spawning inside obstacles', async () => {
		const w = normalizeWorld({ obstacles: [{ type: 'box', pos: [0, 0.2, 0], size: [1, 0.4, 1] }] });
		await expect(
			createEvaluator({ world: w, creature: creaturePreset('quadruped') })
		).rejects.toThrow(/spawns inside/);
	});
});

describe('repeated evaluation', () => {
	it('evaluates hundreds of candidate brains without restarting', async () => {
		const w = normalizeWorld({
			sim: { physicsHz: 120, brainHz: 30, duration: 1, solverIterations: 4, pgsIterations: 2 }
		});
		const ev = await createEvaluator({ world: w, creature: creaturePreset('quadruped') });
		const scores: number[] = [];
		for (let i = 0; i < 250; i++) {
			const r = ev.evaluateSync(
				`function think(s) { var o=[]; for (var k=0;k<8;k++) o.push(Math.sin(s.t*${(3 + (i % 10)).toFixed(1)}+k)); return o; }`
			);
			expect(r.status).toBe('ok');
			scores.push(r.score);
		}
		expect(ev.count).toBe(250);
		// Same brain index modulo 10 gives the same score.
		expect(scores[0]).toBe(scores[240]);
	});
});

describe('parallel evaluation', () => {
	it('gives the same results as sequential evaluation', async () => {
		const { createEvaluatorPool } = await import('./pool.ts');
		const c = challenge();
		const srcs = [sine(8), STILL, sine(8).replace('7', '5')];
		const pool = await createEvaluatorPool(c, { workers: 2 });
		try {
			const par = await pool.evaluateBatch(srcs);
			const seq = await (await createEvaluator(c)).evaluateBatch(srcs);
			expect(par.map((r) => r.score)).toEqual(seq.map((r) => r.score));
		} finally {
			await pool.dispose();
		}
	});
});
