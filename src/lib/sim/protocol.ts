import type { Challenge } from '../../../packages/challenges/index.ts';
import type { EvaluationResult } from '../../../packages/simulation/engine.ts';

export interface EvaluateRequest {
	type: 'evaluate';
	id: number;
	challenge: Challenge;
	brain: string;
}

export type WorkerResponse =
	| { type: 'result'; id: number; result: EvaluationResult }
	| { type: 'error'; id: number; message: string };
