/// <reference lib="webworker" />
/**
 * Runs simulations off the main thread. Uses exactly the same packages
 * (Rapier deterministic build + QuickJS sandbox) as the CLI.
 */
import { challengeId } from '../../../packages/serialization/index.ts';
import { createEvaluator, type Evaluator } from '../../../packages/simulation/index.ts';
import type { EvaluateRequest, WorkerResponse } from './protocol.ts';

const evaluators = new Map<string, Evaluator>();

async function evaluatorFor(req: EvaluateRequest): Promise<Evaluator> {
	const id = challengeId(req.challenge);
	let ev = evaluators.get(id);
	if (!ev) {
		ev = await createEvaluator(req.challenge);
		if (evaluators.size > 8) evaluators.clear();
		evaluators.set(id, ev);
	}
	return ev;
}

self.onmessage = async (e: MessageEvent<EvaluateRequest>) => {
	const req = e.data;
	try {
		const ev = await evaluatorFor(req);
		const result = await ev.evaluate(req.brain, { replay: true, telemetry: false });
		const msg: WorkerResponse = { type: 'result', id: req.id, result };
		const transfer: Transferable[] = [];
		if (result.replay) transfer.push(result.replay.data.buffer, result.replay.progress.buffer);
		(self as unknown as Worker).postMessage(msg, transfer);
	} catch (err) {
		const msg: WorkerResponse = {
			type: 'error',
			id: req.id,
			message: (err as Error).message ?? String(err)
		};
		(self as unknown as Worker).postMessage(msg);
	}
};
