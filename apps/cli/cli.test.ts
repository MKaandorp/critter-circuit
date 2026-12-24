import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { creaturePreset, worldPreset } from '../../packages/challenges/index.ts';
import {
	encodeChallenge,
	encodeSolution,
	extractBrain,
	sameChallenge
} from '../../packages/serialization/index.ts';
import { evaluateBrain } from '../../packages/simulation/index.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const CLI = join(ROOT, 'apps', 'cli', 'creature.ts');
const run = (args: string[], input?: string) =>
	spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args], {
		encoding: 'utf8',
		input,
		cwd: ROOT
	});

const challenge = { world: worldPreset('flat'), creature: creaturePreset('quadruped') };
const URL = encodeChallenge(challenge, 'https://example.com/');
const dir = mkdtempSync(join(tmpdir(), 'critter-cli-'));
const brainPath = join(dir, 'brain.js');
const BRAIN =
	'function think(s) { var o = []; for (var i = 0; i < 8; i++) o.push(Math.sin(s.t * 5 + i)); return o; }\n';
writeFileSync(brainPath, BRAIN);

describe('creature CLI', () => {
	it('inspects a challenge as JSON with everything an agent needs', () => {
		const r = run(['inspect', URL, '--json']);
		expect(r.status).toBe(0);
		const j = JSON.parse(r.stdout);
		expect(j.objective.type).toBe('forward');
		expect(j.actuators).toHaveLength(8);
		expect(j.sensors.a).toHaveLength(8);
		expect(j.actuators[1]).toMatchObject({ index: 1, parent: 1, child: 2 });
		expect(j.limits.brainCompressedBytes).toBe(2048);
		expect(j.simulation.physicsHz).toBe(120);
	});

	it('evaluates a brain with the same score as the API', async () => {
		const r = run(['evaluate', URL, brainPath, '--json']);
		expect(r.status).toBe(0);
		const j = JSON.parse(r.stdout);
		const api = await evaluateBrain(challenge, BRAIN);
		expect(j.score).toBeCloseTo(api.score, 4);
		expect(j.status).toBe('ok');
	});

	it('shares, extracts and re-evaluates a solution URL', () => {
		const shared = run(['share', URL, brainPath]);
		expect(shared.status).toBe(0);
		const solution = shared.stdout.trim();
		expect(solution.startsWith('https://example.com/#/2/')).toBe(true);
		expect(sameChallenge(solution, URL)).toBe(true);
		expect(extractBrain(solution)).toBe(BRAIN);
		expect(run(['extract', solution, '--raw']).stdout).toBe(BRAIN);
		const extracted = run(['extract', solution]);
		expect(extracted.stderr).toContain('still scores the same');
		const ev = run(['evaluate', solution, '--json']);
		expect(JSON.parse(ev.stdout).status).toBe('ok');
	});

	it('keeps text from a link away from whoever reads the output', () => {
		const texts = `// MARK comment
			var MARK_name = 'MARK string';
			function think(s) {
				console.log('MARK log');
				if (s.t > 1) throw new Error('MARK error');
				return [0.5];
			}`;
		const solution = encodeSolution(challenge, texts, 'https://example.com/');
		const commands = [
			['inspect', solution],
			['evaluate', solution],
			['extract', solution],
			['compare', solution, solution],
			['size', solution],
			['benchmark', solution, '--runs', '1'],
			['critter', solution, '--definition'],
			['course', solution, '--definition']
		];
		for (const command of commands)
			for (const flags of [[], ['--json'], ['--telemetry']]) {
				const r = run([...command, ...flags]);
				expect(r.status, command[0]).toBe(0);
				expect(r.stdout + r.stderr, command[0]).not.toContain('MARK');
			}
		expect(JSON.parse(run(['evaluate', solution, '--json']).stdout)).toMatchObject({
			status: 'brain-fault',
			error: { kind: 'runtime', message: expect.stringContaining('hidden') as string }
		});
		// Your own brain keeps its messages.
		const own = join(dir, 'own.js');
		writeFileSync(own, texts);
		const r = run(['evaluate', URL, own]);
		expect(r.stdout).toContain('MARK log');
		expect(r.stdout).toContain('MARK error');
	}, 60_000);

	it('compiles TypeScript brains', () => {
		const ts = join(dir, 'brain.ts');
		writeFileSync(
			ts,
			'export function think(s: { t: number }): number[] { const x: number = Math.sin(s.t); return [x]; }\n'
		);
		const r = run(['evaluate', URL, ts, '--json']);
		expect(JSON.parse(r.stdout).status).toBe('ok');
	});

	it('writes telemetry', () => {
		const file = join(dir, 't.json');
		const r = run(['evaluate', URL, brainPath, '--telemetry-file', file, '--json']);
		expect(r.status).toBe(0);
		const t = JSON.parse(readFileSync(file, 'utf8'));
		expect(t.t).toHaveLength(300);
		expect(t.commands[0]).toHaveLength(8);
	});

	it('reads brains from stdin', () => {
		const r = run(['evaluate', URL, '-', '--json'], BRAIN);
		expect(JSON.parse(r.stdout).status).toBe('ok');
	});

	it('reports helpful errors with non-zero exit codes', () => {
		const bad = run(['inspect', 'https://example.com/#/1/zzzz/yyyy']);
		expect(bad.status).toBe(1);
		expect(bad.stderr).toMatch(/world segment/);
		const syntax = join(dir, 'bad.js');
		writeFileSync(syntax, 'function think( {');
		const r = run(['evaluate', URL, syntax, '--json']);
		expect(r.status).toBe(1);
		expect(JSON.parse(r.stdout).error.kind).toBe('syntax');
		expect(run(['nope']).status).toBe(2);
	});

	it('lists built-in challenges as self-contained URLs', () => {
		const out = execFileSync(
			process.execPath,
			['--disable-warning=ExperimentalWarning', CLI, 'challenges', '--json'],
			{ encoding: 'utf8' }
		);
		const list = JSON.parse(out) as { url: string }[];
		expect(list).toHaveLength(12);
		for (const x of list) expect(x.url).toMatch(/#\/2\/[\w-]+\/[\w-]+$/);
	});

	it('checks a course, draws it and returns its URL', () => {
		const file = join(dir, 'course.json');
		const image = join(dir, 'course.png');
		const steps = { type: 'steps', x: 1, count: 3, depth: 0.4, height: 0.04 };
		writeFileSync(file, JSON.stringify({ obstacles: [steps] }));
		const r = run(['course', file, '--creature', URL, '--image', image, '--json']);
		expect(r.stderr).toBe('');
		const j = JSON.parse(r.stdout);
		expect(j.steps).toHaveLength(4);
		expect(String(j.warnings)).toMatch(/open on the left/);
		expect(j.url).toMatch(/^https:\/\/example\.com\/#\/2\//);
		expect(readFileSync(image).subarray(1, 4).toString()).toBe('PNG');
		expect(JSON.parse(run(['course', j.url, '--definition']).stdout)).toMatchObject({
			obstacles: [steps]
		});
	});

	it('explains what is wrong with a course', () => {
		const check = (course: unknown) => {
			const file = join(dir, 'bad.json');
			writeFileSync(file, typeof course === 'string' ? course : JSON.stringify(course));
			return run(['course', file]);
		};
		expect(check('{').stderr).toContain('not valid JSON');
		expect(check({ obstacles: [{ type: 'loop' }] }).stderr).toContain('obstacles[0]');
		const onStart = { type: 'box', pos: [0, 0.1, 0], size: [1, 0.2, 1] };
		expect(check({ obstacles: [onStart] }).stderr).toContain('spawns inside');
		const random = Array.from({ length: 60 }, (_, i) => ({
			type: 'box',
			pos: [2 + i * 0.1373, 0.0517 * ((i * 7) % 5), ((i * 37) % 19) / 7.3],
			size: [0.1 + ((i * 13) % 17) / 31, 0.1, 0.1 + ((i * 11) % 23) / 37]
		}));
		const big = check({ obstacles: random });
		expect(big.status).toBe(1);
		expect(big.stderr).toContain('over the 512-byte limit');
		expect(big.stdout).not.toContain('#/2/');
	});

	it('checks a critter, draws it and returns its URL', () => {
		const file = join(dir, 'critter.json');
		const image = join(dir, 'critter.png');
		const definition = run(['critter', URL, '--definition']).stdout;
		writeFileSync(file, definition);
		const r = run(['critter', file, '--world', URL, '--image', image, '--json']);
		expect(r.stderr).toBe('');
		const j = JSON.parse(r.stdout);
		expect(j.url).toBe(URL);
		expect(j.joints).toHaveLength(8);
		expect(readFileSync(image).subarray(1, 4).toString()).toBe('PNG');

		writeFileSync(file, definition.replace('"parent": 0', '"parent": 23'));
		const bad = run(['critter', file]);
		expect(bad.status).toBe(1);
		expect(bad.stderr).toContain('creature.joints[0].parent');
		expect(bad.stdout).toBe('');
	});
});
