/**
 * Parallel evaluation across worker threads (Node.js only).
 *
 *   const pool = await createEvaluatorPool(challenge, { workers: 8 });
 *   const results = await pool.evaluateBatch(candidates);
 *   await pool.dispose();
 *
 * Each worker owns its own Rapier world and QuickJS module; every evaluation
 * still uses a fresh world and a fresh sandbox, so results are identical to
 * sequential evaluation.
 */
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import type { Challenge } from '../challenges/index.ts';
import type { EvaluateOptions, EvaluationResult } from './engine.ts';
import { prepare } from './engine.ts';

export interface EvaluatorPool {
	readonly size: number;
	evaluate(source: string, opts?: EvaluateOptions): Promise<EvaluationResult>;
	evaluateBatch(sources: string[], opts?: EvaluateOptions): Promise<EvaluationResult[]>;
	dispose(): Promise<void>;
}

interface Job {
	id: number;
	source: string;
	opts: EvaluateOptions;
	resolve: (r: EvaluationResult) => void;
	reject: (e: Error) => void;
}

let workerUrl = new URL('./pool-worker.ts', import.meta.url);

/** Tells a bundle that contains both sides that it was started as a pool worker. */
export const POOL_WORKER_ARG = 'critter-pool-worker';

/** For bundles, where the worker does not live in its own file. */
export function setPoolWorkerUrl(url: URL) {
	workerUrl = url;
}

export async function createEvaluatorPool(
	challenge: Challenge,
	options: { workers?: number } = {}
): Promise<EvaluatorPool> {
	// Validate on the main thread first so errors surface immediately.
	await prepare(challenge);
	const size = Math.max(1, options.workers ?? Math.max(1, availableParallelism() - 1));
	const workers: Worker[] = [];
	const idle: Worker[] = [];
	const queue: Job[] = [];
	const running = new Map<Worker, Job>();
	let nextId = 1;

	const pump = () => {
		while (idle.length && queue.length) {
			const w = idle.pop()!;
			const job = queue.shift()!;
			running.set(w, job);
			w.postMessage({ id: job.id, source: job.source, opts: job.opts });
		}
	};

	await Promise.all(
		Array.from({ length: size }, () => {
			const w = new Worker(workerUrl, {
				workerData: JSON.parse(JSON.stringify(challenge)) as Challenge,
				argv: [POOL_WORKER_ARG],
				execArgv: ['--disable-warning=ExperimentalWarning']
			});
			workers.push(w);
			return new Promise<void>((resolve, reject) => {
				w.once('error', reject);
				w.on(
					'message',
					(msg: { ready?: boolean; id?: number; result?: EvaluationResult; error?: string }) => {
						if (msg.ready) {
							idle.push(w);
							resolve();
							pump();
							return;
						}
						const job = running.get(w);
						running.delete(w);
						idle.push(w);
						if (job) {
							if (msg.error) job.reject(new Error(msg.error));
							else job.resolve(msg.result!);
						}
						pump();
					}
				);
			});
		})
	);

	const evaluate = (source: string, opts: EvaluateOptions = {}) =>
		new Promise<EvaluationResult>((resolve, reject) => {
			queue.push({ id: nextId++, source, opts, resolve, reject });
			pump();
		});

	return {
		size,
		evaluate,
		evaluateBatch: (sources, opts) => Promise.all(sources.map((s) => evaluate(s, opts))),
		dispose: async () => {
			await Promise.all(workers.map((w) => w.terminate()));
		}
	};
}
