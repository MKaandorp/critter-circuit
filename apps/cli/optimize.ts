/**
 * Parameter search behind `creature optimize`. The brain declares its tunable
 * numbers as `var P = [ ... ];`; the search replaces only those numbers, so the
 * structure of the brain stays entirely up to its author.
 */
import type { EvaluationResult } from '../../packages/simulation/index.ts';

const PARAMS = /\b((?:var|let|const)\s+P\s*=\s*\[)([^\]]*)\]/;

export interface Tunable {
	values: number[];
	render: (values: number[]) => string;
}

/** Find `var P = [numbers]` in a brain. Returns null if it is missing or not purely numeric. */
export function findParams(source: string): Tunable | null {
	const m = PARAMS.exec(source);
	if (!m) return null;
	const items = m[2].split(',').map((x) => x.trim());
	if (items[items.length - 1] === '') items.pop();
	const values = items.map((x) => (x === '' ? NaN : Number(x)));
	if (!values.length || !values.every(Number.isFinite)) return null;
	const before = source.slice(0, m.index) + m[1];
	const after = source.slice(m.index + m[0].length - 1);
	return { values, render: (v) => before + v.join(', ') + after };
}

export interface SearchOptions {
	evaluateBatch(sources: string[]): Promise<EvaluationResult[]>;
	batchSize: number;
	seconds: number;
	onProgress?(info: { seconds: number; score: number; evaluations: number }): void;
}

export interface SearchResult {
	source: string;
	startScore: number;
	score: number;
	evaluations: number;
}

function gaussian(): number {
	return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}

/** Hill climbing with an adaptive step size; widens the search again when it stalls. */
export async function searchParams(tunable: Tunable, opts: SearchOptions): Promise<SearchResult> {
	const started = performance.now();
	const elapsed = () => (performance.now() - started) / 1000;
	const [first] = await opts.evaluateBatch([tunable.render(tunable.values)]);
	if (first.status !== 'ok')
		throw new Error(`the starting brain fails (${first.status}): ${first.error?.message}`);

	let best = tunable.values;
	let score = first.score;
	let evaluations = 1;
	let sigma = 1;
	let reported = 0;
	const changeRate = Math.min(1, Math.max(0.3, 3 / best.length));

	while (elapsed() < opts.seconds) {
		const from = best;
		const candidates = Array.from({ length: opts.batchSize }, () => {
			const forced = Math.floor(Math.random() * from.length);
			return from.map((x, i) => {
				if (i !== forced && Math.random() > changeRate) return x;
				const scale = Math.max(Math.abs(x) * 0.3, 0.15);
				return Math.round((x + gaussian() * sigma * scale) * 1e4) / 1e4;
			});
		});
		const results = await opts.evaluateBatch(candidates.map(tunable.render));
		evaluations += results.length;
		let improved = false;
		results.forEach((r, i) => {
			if (r.status === 'ok' && r.score > score) {
				score = r.score;
				best = candidates[i];
				improved = true;
			}
		});
		sigma *= improved ? 1.2 : 0.85;
		if (sigma < 0.02 || sigma > 3) sigma = 1;
		// Agents read this output, so keep it to about ten lines per run.
		if (elapsed() - reported >= opts.seconds / 10) {
			reported = elapsed();
			opts.onProgress?.({ seconds: reported, score, evaluations });
		}
	}
	return { source: tunable.render(best), startScore: first.score, score, evaluations };
}
