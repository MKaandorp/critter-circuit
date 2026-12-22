import { describe, expect, it } from 'vitest';
import { CREATURES, WORLDS, creaturePreset, worldPreset } from '../../packages/challenges/index.ts';
import { encodeSolution } from '../../packages/serialization/index.ts';
import { isEncoded, linkCode, readPart, readable } from './parts.ts';

const BRAIN = 'function think(s) {\n  return [s.t];\n}\n';

describe('parts', () => {
	it('reads every example back from its text and its code', () => {
		for (const { def } of WORLDS) {
			expect(readPart('course', readable('course', def))).toEqual(def);
			expect(readPart('course', linkCode('course', def))).toEqual(def);
		}
		for (const { def } of CREATURES) {
			expect(readPart('critter', readable('critter', def))).toEqual(def);
			expect(readPart('critter', linkCode('critter', def))).toEqual(def);
		}
		expect(readPart('brain', BRAIN)).toBe(BRAIN);
		expect(readPart('brain', ` ${linkCode('brain', BRAIN)}\n`)).toBe(BRAIN);
	});

	it('takes one part from a complete link', () => {
		const challenge = { world: worldPreset('course'), creature: creaturePreset('biped') };
		const url = encodeSolution(challenge, BRAIN);
		expect(readPart('course', url)).toEqual(challenge.world);
		expect(readPart('critter', url)).toEqual(challenge.creature);
		expect(readPart('brain', url)).toBe(BRAIN);
		expect(() => readPart('brain', url.slice(0, url.lastIndexOf('/')))).toThrow('has no brain');
	});

	it('explains what is wrong', () => {
		const critter = creaturePreset('snake');
		expect(() => readPart('course', linkCode('critter', critter))).toThrow('code of a critter');
		expect(() => readPart('course', readable('critter', critter))).toThrow('That is a critter');
		expect(() => readPart('critter', readable('course', worldPreset('flat')))).toThrow(
			'That is a course'
		);
		expect(() => readPart('course', '{ "gravity": 99 }')).toThrow(/^gravity/);
		expect(() => readPart('course', '{ "gravity": }')).toThrow('not valid JSON');
		expect(() => readPart('critter', '')).toThrow('no critter');
	});

	it('does not mistake source code for link code', () => {
		expect(isEncoded(BRAIN)).toBe(false);
		expect(isEncoded('think')).toBe(false);
		expect(isEncoded(linkCode('brain', BRAIN))).toBe(true);
	});

	it('shows the settings of a course, even the default ones', () => {
		const text = readable('course', worldPreset('flat'));
		for (const key of ['name', 'gravity', 'duration', 'friction', 'obstacles'])
			expect(text).toContain(`"${key}"`);
	});
});
