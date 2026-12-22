import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	creaturePreset,
	normalizeCreature,
	normalizeWorld,
	type CreatureDef
} from '../../packages/challenges/index.ts';
import { drawCritter } from './critter-image.ts';
import { describeCritter, testCritter } from './critter.ts';

const report = async (c: CreatureDef) => describeCritter(c, await testCritter(c));
const example = (guide: string): unknown => {
	const text = readFileSync(join(import.meta.dirname, '../../docs', guide), 'utf8');
	return JSON.parse(/```json\n([^]*?)```/.exec(text)![1]);
};

describe('creature critter', () => {
	it.each(['quadruped', 'tripod', 'snake', 'biped'])(
		'finds no problems with the %s',
		async (id) => {
			const r = await report(creaturePreset(id));
			expect(r.warnings).toEqual([]);
			for (const j of r.joints) expect(j.reached).toEqual(j.range);
		}
	);

	it('has guides with examples that work', async () => {
		expect(() => normalizeWorld(example('course-guide.md'))).not.toThrow();
		const r = await report(normalizeCreature(example('critter-guide.md')));
		expect(r.warnings).toEqual([]);
		// The guide says that hanging legs swing forward for positive angles.
		expect(r.joints[0].motion).toMatch(/^\d+ cm forward/);
	});

	it('gives the same result every time', async () => {
		const c = creaturePreset('biped');
		expect(await report(c)).toEqual(await report(c));
	});

	it('notices a body that falls over and weak joints', async () => {
		const c = creaturePreset('quadruped');
		for (const j of c.joints) if (j.type === 'hinge') j.stiffness = 0.5;
		expect((await report(c)).warnings.join()).toMatch(/sags \d+/);
		const tall = normalizeCreature({
			bodies: [
				{
					name: 'pole',
					shape: 'box',
					size: [0.1, 1, 0.1],
					mass: 1,
					pos: [0, 0, 0],
					rot: [0, 0, 12]
				}
			],
			joints: []
		});
		const { warnings } = await report(tall);
		expect(warnings.join()).toMatch(/tips over/);
		expect(warnings.join()).toMatch(/no hinge joints/);
		expect(warnings.join()).toMatch(/no eyes/);
	});

	it('notices a joint that is blocked by the body', async () => {
		const hinge = { torque: 4, speed: 10, stiffness: 20, damping: 0.5, min: -80, max: 80 };
		const c = normalizeCreature({
			bodies: [
				{ name: 'base', shape: 'box', size: [0.6, 0.1, 0.3], mass: 2, pos: [0, 0, 0] },
				{ name: 'arm', shape: 'box', size: [0.04, 0.3, 0.04], mass: 0.1, pos: [0, 0.2, 0] },
				{ name: 'post', shape: 'box', size: [0.05, 0.3, 0.2], mass: 0.3, pos: [0.1, 0.2, 0] }
			],
			joints: [
				{
					type: 'hinge',
					name: 'swing',
					parent: 0,
					child: 1,
					at: [0, 0.05, 0],
					axis: [0, 0, 1],
					...hinge
				},
				{ type: 'fixed', name: 'glue', parent: 0, child: 2, at: [0.1, 0.05, 0] }
			]
		});
		const r = await report(c);
		expect(r.warnings.join()).toMatch(/"swing" was asked for/);
		expect(r.joints[0].reached[0]).toBeGreaterThan(-40);
	});

	it('draws the creature and all its joints', async () => {
		const c = creaturePreset('snake');
		const png = drawCritter(c, await testCritter(c));
		expect(png.subarray(1, 4).toString()).toBe('PNG');
		expect(png.readUInt32BE(16)).toBe(1400);
		expect(png.readUInt32BE(20)).toBeGreaterThan(1000);
	});
});
