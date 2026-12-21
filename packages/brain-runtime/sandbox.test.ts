import { describe, expect, it } from 'vitest';
import { BrainSandbox } from './index.ts';

async function run(source: string, ticks = 3, n = 4) {
	const sb = await BrainSandbox.create();
	const out = new Float64Array(n);
	const outputs: number[][] = [];
	try {
		sb.start(source, { actuators: n }, 123);
		for (let i = 0; i < ticks; i++) {
			sb.think(JSON.stringify({ t: i / 30, dt: 1 / 30 }), out);
			outputs.push(Array.from(out));
		}
		return { ok: true as const, outputs, logs: sb.logs, stats: { ...sb.stats } };
	} catch (e) {
		return { ok: false as const, error: e as Error & { kind: string }, outputs };
	} finally {
		sb.dispose();
	}
}

describe('brain sandbox', () => {
	it('runs a simple brain', async () => {
		const r = await run('function think(s) { return [s.t, -s.t, 0.5, 1]; }');
		expect(r.ok).toBe(true);
		expect(r.outputs[1]).toEqual([1 / 30, -1 / 30, 0.5, 1]);
	});

	it('sanitizes invalid commands predictably', async () => {
		const r = await run('function think(s) { return [NaN, Infinity, -5, "x"]; }', 1);
		expect(r.outputs[0]).toEqual([0, 1, -1, 0]);
		const missing = await run('function think(s) { return [0.3]; }', 1);
		expect(missing.outputs[0]).toEqual([0.3, 0, 0, 0]);
		const notArray = await run('function think(s) { return 7; }', 1);
		expect(notArray.outputs[0]).toEqual([0, 0, 0, 0]);
		const typed = await run('function think(s) { return new Float32Array([0.5, 0.25]); }', 1);
		expect(typed.outputs[0]).toEqual([0.5, 0.25, 0, 0]);
	});

	it('reports syntax errors, missing think and init errors', async () => {
		expect((await run('function think( {')).error?.kind).toBe('syntax');
		expect((await run('var x = 1;')).error?.kind).toBe('missing-think');
		expect(
			(await run('function init(){ throw new Error("bad init") } function think(){}')).error
				?.message
		).toMatch(/bad init/);
	});

	it('reports runtime errors with a location', async () => {
		const r = await run('function think(s) { if (s.t > 0) null.x; return []; }');
		expect(r.ok).toBe(false);
		expect(r.error?.kind).toBe('runtime');
		expect(r.error?.message).toMatch(/TypeError/);
		expect(r.outputs).toHaveLength(1);
	});

	it('enforces CPU, memory and stack limits', async () => {
		expect((await run('function think(s) { for (;;) {} }')).error?.kind).toBe('budget');
		expect((await run('for (;;) {} function think() {}')).error?.kind).toBe('budget');
		expect(
			(await run('var a = []; function think(s) { for (;;) a.push(new Array(1e5).fill(1)); }'))
				.error?.kind
		).toBe('memory');
		const deep = await run(
			'function f(n) { return f(n + 1) + 1; } function think(s) { return [f(0)]; }'
		);
		expect(deep.error?.message).toMatch(/stack overflow/);
		// The sandbox still works after a stack overflow.
		expect((await run('function think(s) { return [1]; }')).ok).toBe(true);
	});

	it('rejects oversized sources', async () => {
		const big = `function think(){}\n//${'x'.repeat(300 * 1024)}`;
		expect((await run(big)).error?.kind).toBe('source');
	});

	it('has no access to host APIs or wall-clock time', async () => {
		const r = await run(
			'function think(s) { return [typeof process, typeof require, typeof fetch, typeof Date, typeof setTimeout, typeof performance, typeof window, typeof __hostLog].map(function (x) { return x === "undefined" ? 0 : 1; }); }',
			1,
			8
		);
		expect(r.outputs[0]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
	});

	it('seeds Math.random deterministically and resets memory per sandbox', async () => {
		const src = 'var n = 0; function think(s) { n++; return [Math.random(), n / 10]; }';
		const a = await run(src, 5, 2);
		const b = await run(src, 5, 2);
		expect(a.outputs).toEqual(b.outputs);
		expect(a.outputs[0][1]).toBe(0.1);
	});

	it('captures console output', async () => {
		const r = await run('function think(s) { console.log("t", s.t, {a: 1}); return []; }', 2);
		expect(r.ok && r.logs[1]).toMatch(/t 0.0333.* \{"a":1\}/);
	});
});
