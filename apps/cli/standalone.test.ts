import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { creaturePreset, worldPreset } from '../../packages/challenges/index.ts';
import { decodeUrl, encodeChallenge } from '../../packages/serialization/index.ts';
import { evaluateBrain } from '../../packages/simulation/index.ts';

const challenge = { world: worldPreset('flat'), creature: creaturePreset('quadruped') };
const URL = encodeChallenge(challenge, 'https://example.com/');
const BRAIN =
	'function think(s) { var o = []; for (var i = 0; i < 8; i++) o.push(Math.sin(s.t * 6 + i)); return o; }\n';

// Outside the repository, so nothing can resolve from node_modules.
const dir = mkdtempSync(join(tmpdir(), 'critter-standalone-'));
const node = (...args: string[]) =>
	spawnSync(process.execPath, args, { encoding: 'utf8', cwd: dir });

describe('standalone creature.mjs', () => {
	beforeAll(() => {
		const build = spawnSync(
			process.execPath,
			[join(import.meta.dirname, 'build.ts'), join(dir, 'creature.mjs')],
			{ encoding: 'utf8' }
		);
		if (build.status !== 0) throw new Error(build.stderr);
		writeFileSync(join(dir, 'brain.js'), BRAIN);
	});

	it('evaluates a brain and shares it as a solution URL', async () => {
		const evaluated = JSON.parse(
			node('creature.mjs', 'evaluate', URL, 'brain.js', '--json').stdout
		);
		expect(evaluated.score).toBeCloseTo((await evaluateBrain(challenge, BRAIN)).score, 4);
		const shared = node('creature.mjs', 'share', URL, 'brain.js');
		expect(shared.status).toBe(0);
		expect(decodeUrl(shared.stdout.trim()).brain).toBe(BRAIN);
	});

	it('comes with the license notices of the packages it contains', () => {
		const bundle = readFileSync(join(dir, 'creature.mjs'), 'utf8');
		const site = readFileSync(join(dir, 'third-party-licenses.txt'), 'utf8');
		for (const text of [bundle, site]) {
			expect(text).toMatch(/@dimforge\/rapier3d-deterministic-compat@\d/);
			expect(text).toMatch(/fflate@\d/);
			expect(text).toContain('Fabrice Bellard');
			expect(text).toContain('Apache License');
		}
		expect(bundle).toContain('// MIT License');
		expect(site).toMatch(/^three@\d/m);
		expect(site).toMatch(/^svelte@\d/m);
	});

	it('works as a library for search scripts', async () => {
		writeFileSync(
			join(dir, 'search.mjs'),
			`import { decodeChallenge, createEvaluatorPool } from './creature.mjs';
			import { readFileSync } from 'node:fs';
			const pool = await createEvaluatorPool(decodeChallenge(${JSON.stringify(URL)}), { workers: 2 });
			const [r] = await pool.evaluateBatch([readFileSync('brain.js', 'utf8')]);
			await pool.dispose();
			console.log(r.score);`
		);
		const r = node('search.mjs');
		expect(r.stderr).toBe('');
		expect(Number(r.stdout)).toBe((await evaluateBrain(challenge, BRAIN)).score);
	});
});
