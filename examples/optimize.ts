/**
 * Example optimization loop: random-restart hill climbing over the
 * parameters of a simple periodic brain, using the in-process API.
 *
 *   node examples/optimize.ts "<challenge-url>" [iterations]
 *
 * This is a template for your own strategies (evolution strategies, CMA-ES,
 * genetic algorithms, ...), not a tuned controller. It prints the best
 * solution URL at the end.
 */
import { decodeChallenge, encodeSolution, parseUrl } from '../packages/serialization/index.ts';
import { createEvaluatorPool } from '../packages/simulation/pool.ts';

const url = process.argv[2];
if (!url) {
	console.error('usage: node examples/optimize.ts "<challenge-url>" [iterations]');
	process.exit(2);
}
const iterations = Number(process.argv[3] ?? 20);
const challenge = decodeChallenge(url);
const n = challenge.creature.joints.filter((j) => j.type === 'hinge').length;

// Parameters: frequency, then amplitude, phase and offset per actuator.
type Params = number[];
const brainFor = (p: Params) =>
	`var P=${JSON.stringify(p.map((x) => Math.round(x * 1000) / 1000))};
function think(s){var o=[],w=6.2832*P[0]*s.t;for(var i=0;i<${n};i++)o.push(P[1+3*i]*Math.sin(w+P[2+3*i])+P[3+3*i]);return o;}`;

const random = (): Params => [
	0.5 + Math.random() * 2,
	...Array.from({ length: n }, () => [
		Math.random(),
		Math.random() * 6.28,
		(Math.random() - 0.5) * 0.6
	]).flat()
];
const mutate = (p: Params, scale: number): Params =>
	p.map((x, i) =>
		i === 0 ? Math.max(0.2, x + (Math.random() - 0.5) * scale) : x + (Math.random() - 0.5) * scale
	);

const pool = await createEvaluatorPool(challenge);
const BATCH = pool.size * 2;
let best: Params = random();
let bestScore = (await pool.evaluate(brainFor(best))).score;
const t0 = performance.now();
let evaluations = 1;
for (let it = 0; it < iterations; it++) {
	const candidates = Array.from({ length: BATCH }, (_, k) =>
		k === 0 ? random() : mutate(best, 0.4)
	);
	const results = await pool.evaluateBatch(candidates.map(brainFor));
	evaluations += results.length;
	results.forEach((r, k) => {
		if (r.status === 'ok' && r.score > bestScore) {
			bestScore = r.score;
			best = candidates[k];
		}
	});
	console.error(
		`iteration ${it + 1}: best ${bestScore.toFixed(3)} m (${evaluations} evaluations, ${((evaluations / (performance.now() - t0)) * 1000).toFixed(1)}/s)`
	);
}
await pool.dispose();
console.log(encodeSolution(challenge, brainFor(best), parseUrl(url).base || undefined));
