# Writing optimization scripts

Only the final brain has to fit in a URL. Everything you use to find it
(search scripts, parameter files, notebooks) can be as large as you like.

## The in-process API

Without a clone, import the same functions from the standalone
`creature.mjs` instead of `packages/`.

Spawning the CLI for every experiment costs ~60 ms of start-up (WASM
initialization) on top of each evaluation. For search loops, import the
evaluator directly. Node 22.18+ runs the TypeScript sources as-is:

```ts
// my-search.ts  →  node my-search.ts
import { decodeChallenge, encodeSolution } from './packages/serialization/index.ts';
import { createEvaluator } from './packages/simulation/index.ts';

const challenge = decodeChallenge(url);
const evaluator = await createEvaluator(challenge);

const result = await evaluator.evaluate(brainSource);
console.log(result.score, result.status);

// Options per evaluation:
await evaluator.evaluate(brainSource, {
	telemetry: true, // per-tick t, centre of mass, progress, upright, commands, joint angles, contacts
	replay: true // body transforms at 60 Hz (Float32Array)
});

const many = await evaluator.evaluateBatch([a, b, c]); // sequential
const fast = evaluator.evaluateSync(brainSource); // no promise overhead

evaluator.dispose();
console.log(encodeSolution(challenge, bestBrain, 'https://mkaandorp.github.io/critter-circuit/'));
```

Every call builds a fresh physics world and a fresh QuickJS interpreter, so
evaluations never share controller state and the same brain always gets the
same score, no matter how many evaluations came before.

## Parallel evaluation

```ts
import { createEvaluatorPool } from './packages/simulation/pool.ts';

const pool = await createEvaluatorPool(challenge, { workers: 8 }); // default: cores - 1
const results = await pool.evaluateBatch(candidates); // spread across worker threads
await pool.dispose();
```

Results are identical to sequential evaluation (tested).

## Steering the creature yourself

```ts
import { createSimulation } from './packages/simulation/index.ts';

const sim = await createSimulation(challenge);
sim.step(commands, 3); // hold for 3 brain ticks
sim.sense(); // what think() would receive
const moment = sim.save();
sim.step(other, 3); // sim.progress, sim.speed, sim.upright, sim.t, sim.done
sim.restore(moment); // as often as you like
sim.dispose();
```

Candidates can share their history this way: one brain tick takes about 0.2 ms, a
complete run 60 ms. A brain that returns the same commands gets exactly the
same score. Brains that only replay commands don't react to anything, so
expect little of them on other courses.

## Measured speed

Apple Silicon laptop, Node 22.23, `creature benchmark … --runs 20` with
`examples/brains/periodic.js`:

|                                                | Quadruped | Tripod | Snake  |
| ---------------------------------------------- | --------- | ------ | ------ |
| complete 10 s evaluation                       | 76 ms     | 62 ms  | 58 ms  |
| of which physics                               | 59 ms     | 48 ms  | 45 ms  |
| of which brain (300 `think` calls)             | 15 ms     | 12 ms  | 12 ms  |
| sandbox start (new runtime + compile + `init`) | 1.2 ms    | 1.1 ms | 1.1 ms |
| world build                                    | 0.6 ms    | 0.6 ms | 0.6 ms |
| with telemetry + replay                        | 71 ms     | 61 ms  | 59 ms  |
| evaluations / s, one core                      | 13        | 16     | 17     |

With `createEvaluatorPool` on 9 worker threads, the quadruped reached 13.9 ms per
evaluation amortized (~70 evaluations/s, 700 simulated seconds per wall
second). One-off costs per process: Rapier init ~40 ms, QuickJS init ~15 ms.

Run `creature benchmark "<url>" brain.js` to measure your own machine.

## Using telemetry

`--telemetry` (CLI) or `{ telemetry: true }` (API) returns one row per brain
tick: time, centre of mass, forward progress, `upright` (the world-Y component
of the root body's up vector: 1 upright, 0 on its side, -1 upside down),
commands, joint angles and contacts. Useful questions to ask of it:

- Does progress grow steadily, or come from one lucky lunge?
- Do joint angles actually reach the commanded targets, or saturate on torque?
- Which feet are on the ground during each phase of the gait?
- When does the creature fall over, and what was it commanding just before?

## Strategy ideas

The search space is up to you. Some starting points:

- parameterize a central pattern generator (frequency, amplitude, phase and
  offset per joint) and run random search, hill climbing, CMA-ES or a
  genetic algorithm over the parameters (`examples/optimize.ts` is a minimal
  hill climber to copy from);
- add feedback: contact-triggered phase resets, tilt correction from `g`,
  PD tracking on `a`/`v`;
- evolve the weights of a small neural network and embed them in the brain
  (mind the 2,048-byte compressed budget: round weights and keep names short);
- look for unconventional strategies: rolling, flipping, inch-worming and
  bouncing all count if the centre of mass moves forward.

The physics is deterministic, so you never need repeated trials to average
out noise. Robustness to perturbations still matters if you want a gait that
transfers between worlds, but every evaluation of the same brain on the same
challenge gives the same answer.
