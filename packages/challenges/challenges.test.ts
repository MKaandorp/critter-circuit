import { describe, expect, it } from 'vitest';
import {
	CREATURES,
	ValidationError,
	creaturePreset,
	normalizeCreature,
	normalizeWorld,
	buildStaticBoxes,
	worldPreset
} from './index.ts';
import { dcos, dsin, datan2, qeulerDeg, qrot, qtwist } from '../shared/math.ts';

const base = () =>
	structuredClone(creaturePreset('quadruped')) as unknown as Record<string, unknown> & {
		bodies: Record<string, unknown>[];
		joints: Record<string, unknown>[];
		sensors: Record<string, unknown>;
	};

describe('deterministic math', () => {
	it('matches Math within 1e-12', () => {
		for (let x = -20; x <= 20; x += 0.137) {
			expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-12);
			expect(Math.abs(dcos(x) - Math.cos(x))).toBeLessThan(1e-12);
			for (let y = -3; y <= 3; y += 0.71)
				expect(Math.abs(datan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-12);
		}
	});

	it('builds rotations consistently', () => {
		const q = qeulerDeg([0, 0, 90]);
		const v = qrot(q, [1, 0, 0]);
		expect(v[1]).toBeCloseTo(1, 12);
		expect(qtwist(q, [0, 0, 1])).toBeCloseTo(Math.PI / 2, 12);
	});
});

describe('creature validation', () => {
	it('accepts all built-in creatures', () => {
		for (const c of CREATURES) expect(normalizeCreature(c.def)).toEqual(c.def);
	});

	const reject = (mut: (c: ReturnType<typeof base>) => void, re: RegExp) => {
		const c = base();
		mut(c);
		expect(() => normalizeCreature(c)).toThrow(ValidationError);
		expect(() => normalizeCreature(c)).toThrow(re);
	};

	it('rejects bad shapes and sizes', () => {
		reject((c) => (c.bodies[0].shape = 'torus'), /bodies\[0\]\.shape: expected one of/);
		reject((c) => (c.bodies[0].size = [0.1]), /box needs 3 size value/);
		reject((c) => (c.bodies[1].mass = 0), /bodies\[1\]\.mass: 0 is outside/);
		reject((c) => (c.bodies[1].mass = Number.NaN), /expected a finite number/);
	});

	it('rejects invalid joint graphs', () => {
		reject((c) => (c.joints[0].child = 40), /does not exist|outside the allowed range/);
		reject((c) => (c.joints[1].child = 0), /root body/);
		reject((c) => (c.joints[1].child = 1), /already has a parent|parent and child must differ/);
		reject((c) => c.joints.splice(0, 1), /not connected to the root/);
		reject((c) => (c.joints[0].min = 10), /outside the allowed range/);
		reject((c) => (c.joints[0].axis = [0, 0, 0]), /axis must be non-zero/);
	});

	it('rejects anchors far from the connected bodies', () => {
		reject((c) => (c.joints[0].at = [2, 0, 0]), /anchor is .* away from/);
	});

	it('enforces resource limits', () => {
		reject((c) => {
			for (let i = 0; i < 30; i++) c.bodies.push({ ...c.bodies[1], name: `extra${i}` });
		}, /at most 24 entries/);
		reject((c) => (c.unknown = 1), /unknown property "unknown"/);
	});

	it('validates sensors and eyes', () => {
		reject((c) => ((c.sensors as { c: number[] }).c = [99]), /does not exist|outside/);
		reject((c) => (c.sensors.load = [20]), /sensors\.load\[0\].*does not exist/);
	});
});

describe('world validation', () => {
	it('requires brainHz to divide physicsHz', () => {
		expect(() =>
			normalizeWorld({
				sim: { physicsHz: 120, brainHz: 7, duration: 10, solverIterations: 4, pgsIterations: 2 }
			})
		).toThrow(/must divide physicsHz/);
	});

	it('expands obstacles deterministically', () => {
		const a = buildStaticBoxes(worldPreset('course'));
		const b = buildStaticBoxes(worldPreset('course'));
		expect(a).toEqual(b);
		expect(a.length).toBeGreaterThan(30);
	});

	it('splits the ground around gaps', () => {
		const w = normalizeWorld({ ground: { gaps: [[3, 4]] } });
		const boxes = buildStaticBoxes(w);
		expect(boxes.filter((b) => b.kind === 'ground')).toHaveLength(2);
		expect(boxes.filter((b) => b.kind === 'pit')).toHaveLength(1);
	});
});
