import { describe, expect, it } from 'vitest';
import {
	CREATURES,
	WORLDS,
	creaturePreset,
	normalizeCreature,
	normalizeWorld
} from '../challenges/index.ts';
import { courseName, critterIdentity, speciesName } from './index.ts';

const quadruped = creaturePreset('quadruped');
const brain = (k: number) => `function think(s) { return [Math.sin(s.t * ${k})]; }`;
const hueOf = (hex: string) => {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
	const d = Math.max(r, g, b) - Math.min(r, g, b);
	const h = r >= g && r >= b ? (g - b) / d : g >= b ? (b - r) / d + 2 : (r - g) / d + 4;
	return (h * 60 + 360) % 360;
};

describe('critterIdentity', () => {
	it('never renames or recolours an existing critter', () => {
		// Frozen: people will know critters by these names. They changed once, with format version 2.
		const { title, color } = critterIdentity(quadruped, brain(1));
		expect({ title, color }).toEqual({ title: 'a Mudgrub named Mopley', color: '#faff5c' });
	});

	it('gives every built-in creature its own species', () => {
		// Frozen, like the critter above.
		expect(CREATURES.map((c) => `${c.id}: ${speciesName(c.def)}`)).toEqual([
			'quadruped: Mudgrub',
			'tripod: Bumbleskink',
			'snake: Acornnewt',
			'biped: Marshgob'
		]);
	});

	it('derives the species from the code, and rejects names given by an author', () => {
		expect(speciesName(structuredClone(quadruped))).toBe(speciesName(quadruped));
		expect(() => normalizeCreature({ ...quadruped, name: 'Super Racer' })).toThrow(
			/unknown property/
		);
		const heavier = structuredClone(quadruped);
		heavier.bodies[0].mass += 0.1;
		expect(speciesName(heavier)).not.toBe(speciesName(quadruped));
	});

	it('derives the individual from the brain', () => {
		const a = critterIdentity(quadruped, brain(1));
		const b = critterIdentity(creaturePreset('biped'), brain(1));
		expect(a.name).toBe(b.name);
		expect(a.species).not.toBe(b.species);
		expect(critterIdentity(quadruped, `\n${brain(1)}\n`)).toEqual(a);
	});

	it('tells similar brains apart', () => {
		const ids = Array.from({ length: 400 }, (_, k) => critterIdentity(quadruped, brain(k)));
		expect(new Set(ids.map((x) => `${x.name} ${x.color}`)).size).toBeGreaterThan(395);
		expect(new Set(ids.map((x) => x.name)).size).toBeGreaterThan(300);
	});

	it('colours every body, but never grass green', () => {
		for (const { def } of CREATURES)
			for (let k = 0; k < 200; k++) {
				const { color, colors } = critterIdentity(def, brain(k));
				expect(colors).toHaveLength(def.bodies.length);
				for (const c of colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
				const hue = hueOf(color);
				expect(hue < 88 || hue > 162).toBe(true);
			}
	});
});

describe('courseName', () => {
	it('never renames a built-in course', () => {
		// Frozen, like the critters.
		expect(WORLDS.map((w) => `${w.id}: ${courseName(w.def)}`)).toEqual([
			'flat: Cheery Meadow',
			'uphill: Bright Slope',
			'course: Restless Stairway'
		]);
	});

	it('derives the name from the code, and rejects names given by an author', () => {
		expect(() => normalizeWorld({ name: 'Super Track' })).toThrow(/unknown property/);
		expect(courseName(normalizeWorld({ gravity: 9.81 }))).toBe(courseName(normalizeWorld({})));
		expect(courseName(normalizeWorld({ gravity: 5 }))).not.toBe(courseName(normalizeWorld({})));
	});

	it('hints at what is on the course', () => {
		const steps = { type: 'steps', x: 1, count: 3, depth: 0.4, height: 0.04 };
		const name = (world: object) => courseName(normalizeWorld(world));
		expect(name({ obstacles: [steps] })).toMatch(
			/ (Ladder|Landing|Stairs|Stairway|Steps|Temple|Terrace|Tower)$/
		);
		expect(name({ obstacles: [steps], ground: { gaps: [[2, 3]] } })).toMatch(
			/ (Canyon|Chasm|Gap|Gorge|Gulch|Hop|Leap|Ravine)$/
		);
	});

	it('tells similar courses apart', () => {
		const names = Array.from({ length: 100 }, (_, k) => courseName(normalizeWorld({ seed: k })));
		expect(new Set(names).size).toBeGreaterThan(80);
	});
});
