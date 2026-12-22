/**
 * `creature` - command-line interface for Critter Circuit, designed for
 * autonomous AI coding agents. Everything works offline: URLs are decoded
 * locally, never fetched.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { CREATURES, WORLDS, worldPreset, creaturePreset } from '../../packages/challenges/index.ts';
import {
	DEFAULT_SITE,
	UrlError,
	brainSize,
	challengeId,
	decodeUrl,
	encodeChallenge,
	extractBrain,
	parseUrl,
	replaceBrain,
	sizeReport,
	type DecodedUrl
} from '../../packages/serialization/index.ts';
import { BrainSandbox, loadQuickJS } from '../../packages/brain-runtime/index.ts';
import { ValidationError } from '../../packages/challenges/schema.ts';
import {
	createEvaluator,
	loadRapier,
	buildWorld,
	type EvaluationResult
} from '../../packages/simulation/index.ts';
import { createEvaluatorPool } from '../../packages/simulation/pool.ts';
import { formatInspect, inspectChallenge } from './inspect.ts';
import { findParams, searchParams } from './optimize.ts';

const HELP = `creature - Critter Circuit CLI (offline; URLs are decoded locally)

Usage:
  creature inspect  <challenge-url> [--json]
  creature evaluate <challenge-url> <brain.js|brain.ts> [--json] [--telemetry] [--telemetry-file out.json]
  creature evaluate <solution-url> [--json] [--telemetry]
  creature optimize <challenge-url> <brain.js> [--seconds 30] [--out brain.best.js] [--workers N] [--json]
  creature share    <challenge-url> <brain.js|brain.ts> [--json] [--base https://site/]
  creature extract  <solution-url>            (prints the brain source to stdout)
  creature benchmark <challenge-url> <brain.js> [--runs N] [--json]
  creature size     <url> [--json]
  creature compare  <solution-url-a> <solution-url-b> [--json]
  creature challenges [--world flat|uphill|course] [--creature pebble|tripod|noodle] [--base URL]

Notes:
  - Pass "-" as the brain path to read the brain from stdin.
  - .ts brains are transpiled to JavaScript (types stripped) before evaluation and sharing.
  - optimize tunes the numbers in a "var P = [1.5, 0.3, ...];" line of your brain, on all CPU cores.
  - --telemetry adds per-tick traces (time, centre of mass, commands, joint angles, contacts).
  - Exit code: 0 success, 1 invalid input or brain error, 2 usage error.
`;

interface Args {
	positional: string[];
	flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): Args {
	const positional: string[] = [];
	const flags: Record<string, string | boolean> = {};
	const valued = new Set([
		'telemetry-file',
		'base',
		'runs',
		'world',
		'creature',
		'replay-file',
		'seconds',
		'out',
		'workers'
	]);
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a.startsWith('--')) {
			const eq = a.indexOf('=');
			if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
			else if (valued.has(a.slice(2))) flags[a.slice(2)] = argv[++i] ?? '';
			else flags[a.slice(2)] = true;
		} else positional.push(a);
	}
	return { positional, flags };
}

class UsageError extends Error {}

function out(text: string) {
	process.stdout.write(text.endsWith('\n') ? text : text + '\n');
}

function json(value: unknown) {
	out(JSON.stringify(value, null, 2));
}

async function readBrain(path: string): Promise<string> {
	let source: string;
	if (path === '-') source = readFileSync(0, 'utf8');
	else {
		try {
			source = readFileSync(path, 'utf8');
		} catch (e) {
			throw new UsageError(`cannot read brain file "${path}": ${(e as Error).message}`);
		}
	}
	if (path.endsWith('.ts')) source = await transpileTs(source);
	return source;
}

async function transpileTs(source: string): Promise<string> {
	const ts = await import('typescript').then(
		(m) => m.default,
		() => {
			throw new UsageError('TypeScript brains need the full repository; write a .js brain instead');
		}
	);
	const res = ts.transpileModule(source, {
		compilerOptions: {
			target: ts.ScriptTarget.ES2020,
			module: ts.ModuleKind.ESNext,
			removeComments: false
		},
		reportDiagnostics: true
	});
	const diag = res.diagnostics?.filter((d) => d.category === ts.DiagnosticCategory.Error) ?? [];
	if (diag.length) {
		throw new UsageError(
			`TypeScript errors:\n${diag.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n')}`
		);
	}
	// Brains are scripts with global functions: drop module syntax.
	return (
		res.outputText
			.replace(/^\s*export\s*\{\s*\};?\s*$/gm, '')
			.replace(/^(\s*)export\s+(default\s+)?(?=(async\s+)?function|const|let|var|class)/gm, '$1')
			.replace(/^\/\/# sourceMappingURL=.*$/gm, '')
			.trim() + '\n'
	);
}

function needUrl(args: Args, i = 0): string {
	const u = args.positional[i];
	if (!u) throw new UsageError('missing URL argument');
	return u;
}

function baseOf(url: string, flags: Args['flags']): string {
	if (typeof flags.base === 'string') return flags.base;
	const b = parseUrl(url).base;
	return b || DEFAULT_SITE;
}

function round(x: number, d = 4) {
	const f = 10 ** d;
	return Math.round(x * f) / f;
}

function summarize(r: EvaluationResult) {
	return {
		status: r.status,
		score: round(r.score),
		duration: r.duration,
		forwardDisplacement: round(r.forwardDisplacement),
		lateralDisplacement: round(r.lateralDisplacement),
		averageSpeed: round(r.averageSpeed),
		maximumSpeed: round(r.maximumSpeed),
		distanceTraveled: round(r.distanceTraveled),
		timeUpright: round(r.timeUpright, 3),
		falls: r.falls,
		maxHeightGain: round(r.maxHeightGain),
		brainCalls: r.brainCalls,
		invalidOutputs: r.invalidOutputs,
		brainCpuTicks: r.brainCpuTicks,
		simulationTimeMs: round(r.simulationTimeMs, 1),
		physicsTimeMs: round(r.physicsTimeMs, 1),
		brainTimeMs: round(r.brainTimeMs, 1),
		...(r.error ? { error: r.error } : {}),
		...(r.logs.length ? { logs: r.logs } : {})
	};
}

function formatResult(r: EvaluationResult): string {
	const s = summarize(r);
	const lines = [
		`status          ${s.status}${r.error ? ` (${r.error.kind}${r.error.t !== null ? ` at t=${r.error.t.toFixed(3)}s` : ''}: ${r.error.message})` : ''}`,
		`score           ${s.score} m`,
		`lateral         ${s.lateralDisplacement} m (positive = right)`,
		`average speed   ${s.averageSpeed} m/s   max ${s.maximumSpeed} m/s`,
		`path length     ${s.distanceTraveled} m`,
		`upright         ${(s.timeUpright * 100).toFixed(1)}%   falls ${s.falls}`,
		`brain           ${s.brainCalls} calls, ${s.invalidOutputs} invalid outputs, ${s.brainCpuTicks} CPU ticks`,
		`timing          ${s.simulationTimeMs} ms total (physics ${s.physicsTimeMs} ms, brain ${s.brainTimeMs} ms)`
	];
	if (r.logs.length) lines.push('logs:', ...r.logs.map((l) => `  ${l}`));
	return lines.join('\n');
}

async function resolveSolution(
	args: Args
): Promise<{ decoded: DecodedUrl; brain: string; url: string }> {
	const url = needUrl(args);
	const decoded = decodeUrl(url);
	const path = args.positional[1];
	let brain: string | undefined;
	if (path) brain = await readBrain(path);
	else brain = decoded.brain;
	if (brain === undefined)
		throw new UsageError(
			'challenge URL has no brain segment: pass a brain file as the second argument'
		);
	return { decoded, brain, url };
}

function telemetryJson(r: EvaluationResult) {
	const t = r.telemetry;
	if (!t) return undefined;
	const r4 = (x: number) => round(x, 4);
	return {
		columns:
			't, com [x,y,z], progress, upright (world-Y of root up vector), commands[], angles[], contacts[]',
		t: t.t.map(r4),
		com: t.com.map((c) => c.map(r4)),
		progress: t.progress.map(r4),
		upright: t.upright.map((x) => round(x, 3)),
		commands: t.commands.map((c) => c.map(r4)),
		angles: t.angles.map((c) => c.map(r4)),
		contacts: t.contacts
	};
}

// ---------------------------------------------------------------- commands

function cmdInspect(args: Args) {
	const url = needUrl(args);
	const d = decodeUrl(url);
	const report = inspectChallenge(d, sizeReport(url));
	if (args.flags.json) json(report);
	else out(formatInspect(report));
}

async function cmdEvaluate(args: Args) {
	const { decoded, brain } = await resolveSolution(args);
	const telemetry = Boolean(args.flags.telemetry || args.flags['telemetry-file']);
	const ev = await createEvaluator(decoded);
	const r = await ev.evaluate(brain, { telemetry });
	ev.dispose();
	const tel = telemetryJson(r);
	if (typeof args.flags['telemetry-file'] === 'string' && tel) {
		writeFileSync(args.flags['telemetry-file'], JSON.stringify(tel));
	}
	const size = brainSize(brain);
	const payload = {
		...summarize(r),
		challengeId: challengeId(decoded),
		brainBytes: size.bytes,
		brainBytesLimit: size.limit,
		...(tel && args.flags.telemetry ? { telemetry: tel } : {})
	};
	if (args.flags.json) json(payload);
	else {
		out(formatResult(r));
		out(`brain size      ${size.bytes}/${size.limit} bytes compressed`);
		if (tel && args.flags.telemetry && !args.flags['telemetry-file']) out(JSON.stringify(tel));
	}
	if (r.status === 'brain-error') process.exitCode = 1;
}

function positive(args: Args, name: string): number | undefined {
	const raw = args.flags[name];
	if (raw === undefined) return undefined;
	const value = Number(raw);
	if (!(value > 0) || !Number.isFinite(value))
		throw new UsageError(`--${name} must be a positive number`);
	return value;
}

async function cmdOptimize(args: Args) {
	const { decoded, brain, url } = await resolveSolution(args);
	const seconds = positive(args, 'seconds') ?? 30;
	const workers = positive(args, 'workers');
	const outFile = typeof args.flags.out === 'string' ? args.flags.out : 'brain.best.js';
	const tunable = findParams(brain);
	if (!tunable)
		throw new UsageError(
			'no tunable parameters: declare them in the brain as "var P = [1.5, 0.3];" (plain numbers only) and use P[0], P[1], ...'
		);
	const pool = await createEvaluatorPool(decoded, {
		workers: workers && Math.ceil(workers)
	});
	const result = await searchParams(tunable, {
		evaluateBatch: (sources) => pool.evaluateBatch(sources),
		batchSize: Math.max(8, pool.size * 2),
		seconds,
		onProgress: (p) =>
			process.stderr.write(
				`${p.seconds.toFixed(0)}s: best ${round(p.score)} m (${p.evaluations} evaluations)\n`
			)
	}).finally(() => pool.dispose());
	writeFileSync(outFile, result.source);
	const seg = parseUrl(url);
	const solution = replaceBrain(
		`${baseOf(url, args.flags)}#/${seg.version}/${seg.world}/${seg.creature}`,
		result.source
	);
	const size = brainSize(result.source);
	const payload = {
		startScore: round(result.startScore),
		score: round(result.score),
		evaluations: result.evaluations,
		brainFile: outFile,
		brainBytes: size.bytes,
		brainBytesLimit: size.limit,
		url: solution
	};
	if (size.bytes > size.limit) {
		process.stderr.write(
			`warning: brain is ${size.bytes} bytes compressed, over the ${size.limit}-byte URL budget; the website will reject it\n`
		);
		process.exitCode = 1;
	}
	if (args.flags.json) json(payload);
	else {
		out(
			`score ${payload.startScore} -> ${payload.score} m after ${result.evaluations} evaluations; saved to ${outFile}`
		);
		out(solution);
	}
}

async function cmdShare(args: Args) {
	const url = needUrl(args);
	const path = args.positional[1];
	if (!path) throw new UsageError('usage: creature share <challenge-url> <brain.js>');
	const brain = await readBrain(path);
	const decoded = decodeUrl(url);
	const base = baseOf(url, args.flags);
	// Keep challenge segments byte-for-byte; only (re)place the brain.
	const seg = parseUrl(url);
	const solution = replaceBrain(`${base}#/${seg.version}/${seg.world}/${seg.creature}`, brain);
	const sizes = sizeReport(solution);
	const ev = await createEvaluator(decoded);
	const r = await ev.evaluate(brain);
	ev.dispose();
	const payload = {
		url: solution,
		score: round(r.score),
		status: r.status,
		...(r.error ? { error: r.error } : {}),
		sizes
	};
	if (!sizes.withinLimits) {
		const b = sizes.segments.find((s) => s.name === 'brain');
		process.stderr.write(
			`warning: brain is ${b?.bytes} bytes compressed, over the ${b?.limit}-byte URL budget; the website will reject it\n`
		);
		process.exitCode = 1;
	}
	if (args.flags.json) json(payload);
	else {
		out(solution);
		process.stderr.write(
			`score ${round(r.score)} m (${r.status}); ${sizes.segments.map((s) => `${s.name} ${s.bytes}/${s.limit} B`).join(', ')}; URL ${sizes.urlLength} chars\n`
		);
	}
}

function cmdExtract(args: Args) {
	out(extractBrain(needUrl(args)));
}

function cmdSize(args: Args) {
	const r = sizeReport(needUrl(args));
	if (args.flags.json) json(r);
	else {
		for (const s of r.segments)
			out(
				`${s.name.padEnd(9)} ${String(s.bytes).padStart(5)} / ${s.limit} bytes (${s.remaining} remaining)`
			);
		out(`url length ${r.urlLength} chars${r.withinLimits ? '' : '  (OVER LIMIT)'}`);
	}
}

async function cmdCompare(args: Args) {
	const a = needUrl(args, 0);
	const b = needUrl(args, 1);
	const da = decodeUrl(a);
	const db = decodeUrl(b);
	const same = challengeId(da) === challengeId(db);
	const results: Record<string, unknown> = {
		sameChallenge: same,
		challengeA: challengeId(da),
		challengeB: challengeId(db)
	};
	for (const [k, d] of [
		['a', da],
		['b', db]
	] as const) {
		if (!d.brain) {
			results[k] = null;
			continue;
		}
		const ev = await createEvaluator(d);
		const r = await ev.evaluate(d.brain);
		ev.dispose();
		results[k] = { score: round(r.score), status: r.status };
	}
	if (args.flags.json) json(results);
	else {
		out(`same challenge: ${same ? 'yes' : 'NO'} (${challengeId(da)} vs ${challengeId(db)})`);
		out(`A: ${JSON.stringify(results.a)}`);
		out(`B: ${JSON.stringify(results.b)}`);
	}
}

async function cmdBenchmark(args: Args) {
	const { decoded, brain } = await resolveSolution(args);
	const runs = Math.max(1, Number(args.flags.runs ?? 20) | 0);
	const tr = performance.now();
	const R = await loadRapier();
	const rapierInit = performance.now() - tr;
	const tq = performance.now();
	const module = await loadQuickJS();
	const quickjsInit = performance.now() - tq;

	// Sandbox initialization (new runtime + compile + init()).
	const ts = performance.now();
	const info = (await import('../../packages/simulation/info.ts')).creatureInfo(decoded);
	for (let i = 0; i < runs; i++) {
		const sb = new BrainSandbox(module);
		try {
			sb.start(brain, info, decoded.world.seed);
		} catch {
			/* measured anyway */
		}
		sb.dispose();
	}
	const sandboxInit = (performance.now() - ts) / runs;

	const tw = performance.now();
	for (let i = 0; i < runs; i++) buildWorld(R, decoded).world.free();
	const worldBuild = (performance.now() - tw) / runs;

	const ev = await createEvaluator(decoded);
	await ev.evaluate(brain); // warm-up
	const plain: EvaluationResult[] = [];
	const t0 = performance.now();
	for (let i = 0; i < runs; i++) plain.push(await ev.evaluate(brain));
	const wall = performance.now() - t0;
	const tele: EvaluationResult[] = [];
	for (let i = 0; i < Math.min(runs, 5); i++)
		tele.push(await ev.evaluate(brain, { telemetry: true, replay: true }));
	ev.dispose();
	const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
	const deterministic = plain.every((r) => r.score === plain[0].score);
	const report = {
		runs,
		deterministic,
		score: round(plain[0].score),
		rapierInitMs: round(rapierInit, 2),
		quickjsInitMs: round(quickjsInit, 2),
		sandboxInitMs: round(sandboxInit, 3),
		worldBuildMs: round(worldBuild, 3),
		physicsMs: round(avg(plain.map((r) => r.physicsTimeMs)), 2),
		brainMs: round(avg(plain.map((r) => r.brainTimeMs)), 2),
		evaluationMs: round(avg(plain.map((r) => r.simulationTimeMs)), 2),
		evaluationWithTelemetryAndReplayMs: round(avg(tele.map((r) => r.simulationTimeMs)), 2),
		evaluationsPerSecond: round((runs / wall) * 1000, 2),
		simulatedSecondsPerWallSecond: round((runs * decoded.world.sim.duration) / (wall / 1000), 1),
		node: process.version,
		platform: `${process.platform}-${process.arch}`
	};
	if (args.flags.json) json(report);
	else for (const [k, v] of Object.entries(report)) out(`${k.padEnd(36)} ${v}`);
}

function cmdChallenges(args: Args) {
	const base = typeof args.flags.base === 'string' ? args.flags.base : DEFAULT_SITE;
	if (args.flags.world || args.flags.creature) {
		const w = worldPreset(String(args.flags.world ?? 'flat'));
		const c = creaturePreset(String(args.flags.creature ?? 'pebble'));
		out(encodeChallenge({ world: w, creature: c }, base));
		return;
	}
	const list = WORLDS.flatMap((w) =>
		CREATURES.map((c) => ({
			world: w.id,
			creature: c.id,
			url: encodeChallenge({ world: w.def, creature: c.def }, base)
		}))
	);
	if (args.flags.json) json(list);
	else for (const x of list) out(`${`${x.world}/${x.creature}`.padEnd(16)} ${x.url}`);
}

const COMMANDS: Record<string, (a: Args) => Promise<void> | void> = {
	inspect: cmdInspect,
	evaluate: cmdEvaluate,
	eval: cmdEvaluate,
	optimize: cmdOptimize,
	share: cmdShare,
	extract: cmdExtract,
	benchmark: cmdBenchmark,
	bench: cmdBenchmark,
	size: cmdSize,
	compare: cmdCompare,
	challenges: cmdChallenges
};

export async function main(argv: string[]): Promise<number> {
	const [cmd, ...rest] = argv;
	if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
		out(HELP);
		return cmd ? 0 : 2;
	}
	const fn = COMMANDS[cmd];
	if (!fn) {
		process.stderr.write(`unknown command "${cmd}"\n\n${HELP}`);
		return 2;
	}
	const args = parseArgs(rest);
	try {
		await fn(args);
		return typeof process.exitCode === 'number' ? process.exitCode : 0;
	} catch (e) {
		if (e instanceof UsageError) {
			process.stderr.write(`error: ${e.message}\n`);
			return 2;
		}
		if (e instanceof UrlError || e instanceof ValidationError) {
			if (args.flags.json) json({ error: e.message });
			else process.stderr.write(`error: ${e.message}\n`);
			return 1;
		}
		throw e;
	}
}
