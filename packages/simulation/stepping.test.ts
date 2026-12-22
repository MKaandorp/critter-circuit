import { describe, expect, it } from 'vitest';
import { CREATURES, creaturePreset, normalizeWorld, worldPreset } from '../challenges/index.ts';
import { createSimulation, evaluateBrain } from './index.ts';

/** Commands per brain tick, and a brain that returns the same ones. */
function plan(actuators: number, ticks: number) {
	const commands = Array.from({ length: ticks }, (_, k) =>
		Array.from({ length: actuators }, (_, i) => ((k * 7 + i * 5 + ((k * i) % 3)) % 11) / 5 - 1)
	);
	const brain = `var C = ${JSON.stringify(commands)}, k = 0; function think(s) { return C[k++]; }`;
	return { commands, brain };
}

describe('createSimulation', () => {
	it.each(CREATURES.map((c) => c.id))(
		'agrees exactly with the official score, also after going back in time (%s)',
		async (id) => {
			const challenge = { world: worldPreset('course'), creature: creaturePreset(id) };
			const sim = await createSimulation(challenge);
			const { commands, brain } = plan(sim.actuators, sim.ticks);
			while (!sim.done) {
				const { tick } = sim;
				if (tick % 20 === 0) {
					const moment = sim.save();
					const before = sim.sense();
					sim.step(new Array<number>(sim.actuators).fill(1), 9);
					sim.restore(moment);
					expect(sim.sense()).toEqual(before);
				}
				sim.step(commands[tick]);
			}
			expect(sim.progress).toBe((await evaluateBrain(challenge, brain)).score);
			sim.dispose();
		}
	);

	it('senses what a brain senses', async () => {
		// The biped has every kind of sensor.
		const challenge = { world: worldPreset('course'), creature: creaturePreset('biped') };
		const sim = await createSimulation(challenge);
		const { commands, brain } = plan(sim.actuators, sim.ticks);
		const probe = brain.replace(
			'return C[k++];',
			// One line per sense: log lines have a maximum length.
			'if (k % 80 === 40) for (var n in s) console.log(n + " " + JSON.stringify(s[n])); return C[k++];'
		);
		const { logs } = await evaluateBrain(challenge, probe);
		const seen: string[] = [];
		while (!sim.done) {
			if (sim.tick % 80 === 40)
				for (const [n, value] of Object.entries(sim.sense()))
					seen.push(`${n} ${JSON.stringify(value)}`);
			sim.restore(sim.save());
			sim.step(commands[sim.tick]);
		}
		expect(seen.length).toBeGreaterThan(20);
		expect(logs.map((l) => l.slice(-(seen[logs.indexOf(l)] ?? '').length))).toEqual(seen);
		sim.dispose();
	});

	it('stops at the end, treats bad commands like a brain does, and handles a partial last tick', async () => {
		const world = normalizeWorld({ sim: { duration: 1.02 } });
		const challenge = { world, creature: creaturePreset('tripod') };
		const sim = await createSimulation(challenge);
		sim.step([5, NaN, -9], 1000);
		expect(sim.done).toBe(true);
		const brain = 'function think() { return [5, NaN, -9]; }';
		expect(sim.progress).toBe((await evaluateBrain(challenge, brain)).score);
		sim.dispose();
	});
});
