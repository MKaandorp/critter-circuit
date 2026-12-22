import type { Challenge } from '../../../packages/challenges/index.ts';
import type { EvaluationResult } from '../../../packages/simulation/engine.ts';
import type { EvaluateRequest, WorkerResponse } from './protocol.ts';

/**
 * Promise wrapper around one simulation worker. Each runner owns its own
 * worker so that the main brain and the brains it races can simulate in parallel,
 * fully independently.
 */
export class SimRunner {
	private worker: Worker;
	private nextId = 1;
	private pending = new Map<
		number,
		{ resolve: (r: EvaluationResult) => void; reject: (e: Error) => void }
	>();

	constructor() {
		this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
		this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
			const msg = e.data;
			const p = this.pending.get(msg.id);
			if (!p) return;
			this.pending.delete(msg.id);
			if (msg.type === 'result') p.resolve(msg.result);
			else p.reject(new Error(msg.message));
		};
		this.worker.onerror = (e) => {
			for (const p of this.pending.values())
				p.reject(new Error(e.message || 'simulation worker crashed'));
			this.pending.clear();
		};
	}

	evaluate(challenge: Challenge, brain: string): Promise<EvaluationResult> {
		const id = this.nextId++;
		const req: EvaluateRequest = { type: 'evaluate', id, challenge: toPlain(challenge), brain };
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			this.worker.postMessage(req);
		});
	}

	dispose() {
		this.worker.terminate();
	}
}

function toPlain<T>(v: T): T {
	// Plain structured clone; strips Svelte proxies.
	return JSON.parse(JSON.stringify(v)) as T;
}
