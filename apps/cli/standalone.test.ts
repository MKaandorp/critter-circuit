import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { creaturePreset, worldPreset } from '../../packages/challenges/index.ts';
import { decodeUrl, encodeChallenge } from '../../packages/serialization/index.ts';
import { evaluateBrain } from '../../packages/simulation/index.ts';
import { findParams } from './optimize.ts';

const challenge = { world: worldPreset('flat'), creature: creaturePreset('pebble') };
const URL = encodeChallenge(challenge, 'https://example.com/');
const BRAIN =
	'var P = [6, 1];\nfunction think(s) { var o = []; for (var i = 0; i < 8; i++) o.push(Math.sin(s.t * P[0] + i * P[1])); return o; }\n';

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

	it('optimizes a brain and returns a solution URL with the reported score', async () => {
		const r = node(
			'creature.mjs',
			'optimize',
			URL,
			'brain.js',
			'--seconds',
			'1',
			'--workers',
			'2',
			'--json'
		);
		expect(r.stderr).not.toContain('error');
		const j = JSON.parse(r.stdout);
		expect(j.score).toBeGreaterThanOrEqual(j.startScore);
		expect(j.startScore).toBeCloseTo((await evaluateBrain(challenge, BRAIN)).score, 4);
		const solution = decodeUrl(j.url);
		expect(solution.brain).toBe(readFileSync(join(dir, 'brain.best.js'), 'utf8'));
		expect((await evaluateBrain(challenge, solution.brain!)).score).toBeCloseTo(j.score, 4);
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

	it('explains what a brain needs before it can be optimized', () => {
		writeFileSync(join(dir, 'fixed.js'), 'function think() { return [0]; }');
		const r = node('creature.mjs', 'optimize', URL, 'fixed.js');
		expect(r.status).toBe(2);
		expect(r.stderr).toContain('var P = [');
	});
});

describe('findParams', () => {
	it('replaces only the numbers', () => {
		const t = findParams('let P = [1, -2.5,\n 3e-1,]; think = 1;')!;
		expect(t.values).toEqual([1, -2.5, 0.3]);
		expect(t.render([4, 5, 6])).toBe('let P = [4, 5, 6]; think = 1;');
	});

	it('rejects missing or non-numeric parameters', () => {
		expect(findParams('function think() {}')).toBeNull();
		expect(findParams('var P = [1, x];')).toBeNull();
		expect(findParams('var P = [];')).toBeNull();
	});
});
