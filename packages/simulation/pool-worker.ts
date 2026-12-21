/** Worker-thread entry for EvaluatorPool (Node.js only). */
import { parentPort, workerData } from 'node:worker_threads';
import type { Challenge } from '../challenges/index.ts';
import { createEvaluator } from './evaluator.ts';
import type { EvaluateOptions } from './engine.ts';

const evaluator = await createEvaluator(workerData as Challenge);
parentPort!.on('message', (msg: { id: number; source: string; opts: EvaluateOptions }) => {
	try {
		const result = evaluator.evaluateSync(msg.source, msg.opts);
		parentPort!.postMessage({ id: msg.id, result });
	} catch (e) {
		parentPort!.postMessage({ id: msg.id, error: (e as Error).message });
	}
});
parentPort!.postMessage({ ready: true });
