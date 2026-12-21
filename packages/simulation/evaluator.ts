/**
 * Programmatic evaluation API for optimization scripts.
 *
 *   const evaluator = await createEvaluator(decodeChallenge(url));
 *   const result = await evaluator.evaluate(brainSource);
 *   evaluator.dispose();
 *
 * Every evaluation builds a fresh physics world and a fresh QuickJS runtime,
 * so evaluations can never share controller state.
 */

import type { Challenge } from '../challenges/index.ts';
import { BrainSandbox, getLoadedQuickJS, loadQuickJS } from '../brain-runtime/index.ts';
import {
	prepare,
	runSimulation,
	type EvaluateOptions,
	type EvaluationResult,
	type PreparedChallenge
} from './engine.ts';

export interface Evaluator {
	readonly challenge: Challenge;
	/** Evaluate one brain. Resolves with the result (never rejects for brain errors). */
	evaluate(source: string, opts?: EvaluateOptions): Promise<EvaluationResult>;
	/** Synchronous variant of evaluate(). */
	evaluateSync(source: string, opts?: EvaluateOptions): EvaluationResult;
	/** Evaluate several brains sequentially. */
	evaluateBatch(sources: string[], opts?: EvaluateOptions): Promise<EvaluationResult[]>;
	/** Number of evaluations performed so far. */
	readonly count: number;
	dispose(): void;
}

export async function createEvaluator(challenge: Challenge): Promise<Evaluator> {
	const [prepared] = await Promise.all([prepare(challenge), loadQuickJS()]);
	return new EvaluatorImpl(prepared);
}

class EvaluatorImpl implements Evaluator {
	private prepared: PreparedChallenge;
	private disposed = false;
	count = 0;

	constructor(prepared: PreparedChallenge) {
		this.prepared = prepared;
	}

	get challenge() {
		return this.prepared.challenge;
	}

	evaluateSync(source: string, opts: EvaluateOptions = {}): EvaluationResult {
		if (this.disposed) throw new Error('evaluator has been disposed');
		const module = getLoadedQuickJS();
		if (!module)
			throw new Error(
				'QuickJS is not loaded (or was reset after a sandbox failure); use evaluate()'
			);
		const sandbox = new BrainSandbox(module, opts.limits);
		try {
			this.count++;
			return runSimulation(this.prepared, sandbox, source, opts);
		} finally {
			sandbox.dispose();
		}
	}

	async evaluate(source: string, opts: EvaluateOptions = {}): Promise<EvaluationResult> {
		if (this.disposed) throw new Error('evaluator has been disposed');
		const module = await loadQuickJS();
		const sandbox = new BrainSandbox(module, opts.limits);
		try {
			this.count++;
			return runSimulation(this.prepared, sandbox, source, opts);
		} finally {
			sandbox.dispose();
		}
	}

	async evaluateBatch(sources: string[], opts: EvaluateOptions = {}): Promise<EvaluationResult[]> {
		const out: EvaluationResult[] = [];
		for (const s of sources) out.push(await this.evaluate(s, opts));
		return out;
	}

	dispose(): void {
		this.disposed = true;
	}
}

/** One-shot convenience: evaluate a brain against a challenge. */
export async function evaluateBrain(
	challenge: Challenge,
	source: string,
	opts: EvaluateOptions = {}
): Promise<EvaluationResult> {
	const ev = await createEvaluator(challenge);
	try {
		return await ev.evaluate(source, opts);
	} finally {
		ev.dispose();
	}
}
