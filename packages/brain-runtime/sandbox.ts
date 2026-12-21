/**
 * Sandboxed brain execution using QuickJS compiled to WebAssembly.
 *
 * Brains are untrusted code from shared URLs. They run inside a QuickJS
 * interpreter with its own heap; they never touch the host JavaScript engine,
 * the DOM, the network, the filesystem or the physics engine. The only things
 * they can see are the JSON values we pass in.
 *
 * Determinism:
 *  - every evaluation gets a brand-new QuickJS runtime (memory always resets)
 *  - Date is removed, Math.random is a seeded PRNG
 *  - CPU budgets are counted in QuickJS interrupt polls, which happen after a
 *    fixed amount of bytecode work and are therefore reproducible
 *  - a wall-clock watchdog exists only as a safety net for runaway code
 */

import {
	newQuickJSWASMModuleFromVariant,
	type QuickJSContext,
	type QuickJSHandle,
	type QuickJSRuntime,
	type QuickJSWASMModule
} from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-singlefile-mjs-release-sync';
import { LIMITS } from '../shared/limits.ts';

let modulePromise: Promise<QuickJSWASMModule> | undefined;
let moduleGeneration = 0;

/** Load (once) and return the QuickJS WebAssembly module. */
export function loadQuickJS(): Promise<QuickJSWASMModule> {
	modulePromise ??= newQuickJSWASMModuleFromVariant(variant).then((m) => (loadedModule = m));
	return modulePromise;
}

let loadedModule: QuickJSWASMModule | undefined;

/** The loaded QuickJS module, if loadQuickJS() has resolved (and it was not poisoned). */
export function getLoadedQuickJS(): QuickJSWASMModule | undefined {
	return loadedModule;
}

/**
 * Forget the current QuickJS module. Used when a host-level failure (for
 * example a native stack overflow inside WebAssembly) may have left the
 * module's memory in an inconsistent state; the next sandbox gets a fresh one.
 */
function poisonModule() {
	modulePromise = undefined;
	loadedModule = undefined;
	moduleGeneration++;
}

export type BrainErrorKind =
	'syntax' | 'missing-think' | 'init' | 'runtime' | 'budget' | 'memory' | 'watchdog' | 'source';

export class BrainError extends Error {
	readonly kind: BrainErrorKind;
	constructor(kind: BrainErrorKind, message: string) {
		super(message);
		this.name = 'BrainError';
		this.kind = kind;
	}
}

export interface SandboxLimits {
	memoryBytes: number;
	stackBytes: number;
	initBudget: number;
	thinkBudget: number;
	totalBudget: number;
	watchdogMs: number;
	maxSourceBytes: number;
}

export const DEFAULT_SANDBOX_LIMITS: SandboxLimits = {
	memoryBytes: LIMITS.sandbox.memoryBytes,
	stackBytes: LIMITS.sandbox.stackBytes,
	initBudget: LIMITS.sandbox.initBudget,
	thinkBudget: LIMITS.sandbox.thinkBudget,
	totalBudget: LIMITS.sandbox.totalBudget,
	watchdogMs: LIMITS.sandbox.watchdogMs,
	maxSourceBytes: LIMITS.maxBrainSourceBytes
};

const PRELUDE = `
(function (seed) {
  var s = seed >>> 0;
  var rnd = function random() {
    s = (s + 0x6d2b79f5) >>> 0;
    var t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Object.defineProperty(Math, 'random', { value: rnd, writable: false, configurable: false });
  var log = globalThis.__hostLog;
  delete globalThis.__hostLog;
  var fmt = function (args) {
    var parts = [];
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (typeof a === 'string') parts.push(a);
      else { try { parts.push(JSON.stringify(a)); } catch (e) { parts.push(String(a)); } }
    }
    return parts.join(' ');
  };
  globalThis.console = {
    log: function () { log(fmt(arguments)); },
    info: function () { log(fmt(arguments)); },
    warn: function () { log(fmt(arguments)); },
    error: function () { log(fmt(arguments)); }
  };
})(__SEED__);
`;

const DRIVER = `
(function () {
  var thinkFn = typeof think === 'function' ? think : undefined;
  var initFn = typeof init === 'function' ? init : undefined;
  var parse = JSON.parse, stringify = JSON.stringify, isArray = Array.isArray;
  var bad = 0;
  return {
    hasThink: !!thinkFn,
    init: function (json) { if (initFn) initFn(parse(json)); },
    tick: function (json, n) {
      var out = thinkFn(parse(json));
      var res = new Array(n);
      var list = isArray(out) || ArrayBuffer.isView(out) ? out : null;
      if (!list) bad++;
      for (var i = 0; i < n; i++) {
        var x = list ? list[i] : 0;
        if (typeof x !== 'number') { if (list) bad++; x = 0; }
        else if (x !== x) { bad++; x = 0; }
        else if (x > 1) { if (x === Infinity) bad++; x = 1; }
        else if (x < -1) { if (x === -Infinity) bad++; x = -1; }
        res[i] = x;
      }
      res.push(bad);
      return stringify(res);
    }
  };
})()
`;

export interface SandboxStats {
	/** Interrupt polls consumed (a deterministic measure of brain CPU work). */
	cpuTicks: number;
	/** Number of invalid command values that were replaced or clamped. */
	invalidOutputs: number;
}

/**
 * One brain instance. Create, call start(), call think() repeatedly, dispose().
 * A sandbox is single-use: a new evaluation needs a new sandbox.
 */
export class BrainSandbox {
	readonly logs: string[] = [];
	readonly stats: SandboxStats = { cpuTicks: 0, invalidOutputs: 0 };
	private runtime: QuickJSRuntime;
	private ctx: QuickJSContext;
	private tickFn: QuickJSHandle | undefined;
	private driver: QuickJSHandle | undefined;
	private phaseTicks = 0;
	private phaseBudget = 0;
	private deadline = 0;
	private abortReason: BrainErrorKind | undefined;
	private limits: SandboxLimits;
	private disposed = false;
	private poisoned = false;
	private generation = moduleGeneration;
	/** Simulation time attached to log lines. */
	logTime = 0;

	constructor(module: QuickJSWASMModule, limits: Partial<SandboxLimits> = {}) {
		this.limits = { ...DEFAULT_SANDBOX_LIMITS, ...limits };
		this.runtime = module.newRuntime();
		this.runtime.setMemoryLimit(this.limits.memoryBytes);
		this.runtime.setMaxStackSize(this.limits.stackBytes);
		this.runtime.setInterruptHandler(() => {
			this.phaseTicks++;
			this.stats.cpuTicks++;
			if (this.phaseTicks > this.phaseBudget) {
				this.abortReason = 'budget';
				return true;
			}
			if (this.stats.cpuTicks > this.limits.totalBudget) {
				this.abortReason = 'budget';
				return true;
			}
			if ((this.stats.cpuTicks & 15) === 0 && Date.now() > this.deadline) {
				this.abortReason = 'watchdog';
				return true;
			}
			return false;
		});
		this.ctx = this.runtime.newContext({
			intrinsics: {
				BaseObjects: true,
				Date: false,
				Eval: true,
				StringNormalize: true,
				RegExp: true,
				JSON: true,
				Proxy: true,
				MapSet: true,
				TypedArrays: true,
				Promise: true
			}
		});
	}

	static async create(limits: Partial<SandboxLimits> = {}): Promise<BrainSandbox> {
		return new BrainSandbox(await loadQuickJS(), limits);
	}

	private begin(budget: number) {
		this.phaseTicks = 0;
		this.phaseBudget = budget;
		this.abortReason = undefined;
	}

	private fail(kind: BrainErrorKind, err: unknown): BrainError {
		const reason = this.abortReason;
		this.abortReason = undefined;
		if (reason === 'budget') {
			return new BrainError(
				'budget',
				kind === 'init' || kind === 'syntax'
					? `initialization exceeded its CPU budget (${this.limits.initBudget} ticks)`
					: `think() exceeded its CPU budget (${this.limits.thinkBudget} ticks per call, ${this.limits.totalBudget} total)`
			);
		}
		if (reason === 'watchdog')
			return new BrainError(
				'watchdog',
				`brain exceeded the ${this.limits.watchdogMs} ms wall-clock watchdog`
			);
		const e = err as { name?: string; message?: string; stack?: string } | undefined;
		const message = e?.message ?? String(err);
		if (/out of memory/i.test(message))
			return new BrainError(
				'memory',
				`brain ran out of memory (limit ${this.limits.memoryBytes} bytes)`
			);
		const name = e?.name && e.name !== 'Error' ? `${e.name}: ` : '';
		const where = e?.stack ? ` ${String(e.stack).trim().split('\n')[0]}` : '';
		return new BrainError(kind, `${name}${message}${where}`);
	}

	private guard<T>(fn: () => T): T {
		try {
			return fn();
		} catch (e) {
			if (e instanceof BrainError) throw e;
			// A host exception escaped from inside QuickJS: the module is no longer trustworthy.
			this.poisoned = true;
			poisonModule();
			const msg = (e as Error)?.message ?? String(e);
			throw new BrainError('runtime', `sandbox failure: ${msg}`);
		}
	}

	/** Compile the brain and run init(). Throws BrainError. */
	start(source: string, creatureInfo: unknown, seed: number): void {
		this.guard(() => this.startInner(source, creatureInfo, seed));
	}

	private startInner(source: string, creatureInfo: unknown, seed: number): void {
		const bytes = new TextEncoder().encode(source).length;
		if (bytes > this.limits.maxSourceBytes) {
			throw new BrainError(
				'source',
				`brain source is ${bytes} bytes; the limit is ${this.limits.maxSourceBytes}`
			);
		}
		this.deadline = Date.now() + this.limits.watchdogMs;
		const ctx = this.ctx;
		const logFn = ctx.newFunction('log', (h) => {
			if (this.logs.length < LIMITS.sandbox.maxLogLines) {
				const line = ctx.getString(h).slice(0, LIMITS.sandbox.maxLogLineLength);
				this.logs.push(`[t=${this.logTime.toFixed(3)}] ${line}`);
			}
		});
		ctx.setProp(ctx.global, '__hostLog', logFn);
		logFn.dispose();

		this.begin(this.limits.initBudget);
		const pre = ctx.evalCode(PRELUDE.replace('__SEED__', String(seed >>> 0)), 'prelude.js');
		if (pre.error) {
			const err: unknown = ctx.dump(pre.error);
			pre.error.dispose();
			throw this.fail('init', err);
		}
		pre.value.dispose();

		const res = ctx.evalCode(source, 'brain.js', { type: 'global' });
		if (res.error) {
			const err: unknown = ctx.dump(res.error);
			res.error.dispose();
			const kind = (err as { name?: string })?.name === 'SyntaxError' ? 'syntax' : 'init';
			throw this.fail(kind, err);
		}
		res.value.dispose();

		const drv = ctx.evalCode(DRIVER, 'driver.js');
		if (drv.error) {
			const err: unknown = ctx.dump(drv.error);
			drv.error.dispose();
			throw this.fail('init', err);
		}
		this.driver = drv.value;
		const hasThink = ctx.getProp(this.driver, 'hasThink');
		const ok = ctx.dump(hasThink) === true;
		hasThink.dispose();
		if (!ok)
			throw new BrainError('missing-think', 'brain does not define a global function think(state)');
		this.tickFn = ctx.getProp(this.driver, 'tick');

		const initFn = ctx.getProp(this.driver, 'init');
		const arg = ctx.newString(JSON.stringify(creatureInfo));
		const r = ctx.callFunction(initFn, ctx.undefined, arg);
		arg.dispose();
		initFn.dispose();
		if (r.error) {
			const err: unknown = ctx.dump(r.error);
			r.error.dispose();
			throw this.fail('init', err);
		}
		r.value.dispose();
	}

	/**
	 * Call think() with a JSON-encoded state; writes sanitized commands into `out`.
	 * Throws BrainError on runtime errors or budget overruns.
	 */
	think(stateJson: string, out: Float64Array): void {
		this.guard(() => this.thinkInner(stateJson, out));
	}

	private thinkInner(stateJson: string, out: Float64Array): void {
		const ctx = this.ctx;
		if (!this.tickFn) throw new BrainError('init', 'sandbox not started');
		this.begin(this.limits.thinkBudget);
		const arg = ctx.newString(stateJson);
		const n = ctx.newNumber(out.length);
		const r = ctx.callFunction(this.tickFn, ctx.undefined, arg, n);
		arg.dispose();
		n.dispose();
		if (r.error) {
			const err: unknown = ctx.dump(r.error);
			r.error.dispose();
			throw this.fail('runtime', err);
		}
		const text = ctx.getString(r.value);
		r.value.dispose();
		const values = JSON.parse(text) as number[];
		for (let i = 0; i < out.length; i++) out[i] = values[i];
		this.stats.invalidOutputs = values[out.length];
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		// A poisoned module is abandoned wholesale; freeing into it could abort.
		if (this.poisoned || this.generation !== moduleGeneration) return;
		try {
			this.tickFn?.dispose();
			this.driver?.dispose();
			this.ctx.dispose();
			this.runtime.dispose();
		} catch {
			poisonModule();
		}
	}
}
