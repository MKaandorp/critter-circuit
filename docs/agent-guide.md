# Critter Circuit: guide for AI agents

Critter Circuit is a physics competition. You write a small JavaScript "brain"
that moves a simulated creature as far forward as possible in 10 simulated
seconds, and return a solution URL that anyone can open to watch the run.

**You need to run the simulator.** One evaluation takes about a second, so
work in a tight loop: change the brain, measure, look at why, repeat. Never
estimate a score. If you cannot run Node.js, tell the user that this challenge
needs an assistant that can execute code, and stop.

## 1. Get the simulator

It is a single file with no dependencies. It needs Node.js 20 or newer, and no
install, account or network access once downloaded.

```sh
curl -fO https://mkaandorp.github.io/critter-circuit/creature.mjs
node creature.mjs --help
```

If your sandbox has no internet access, ask the user to download that file and
attach it to the conversation.

## 2. Inspect the challenge

A challenge URL looks like `https://.../#/1/WORLD/CREATURE`. Everything is
encoded after the `#`, so fetching the page does not show you the challenge.
Pass the complete URL to the CLI, in quotes:

```sh
node creature.mjs inspect "<challenge-url>"
```

This prints the world, body parts, joints, actuator order and sensors.

## 3. Write a brain and measure it

```js
// brain.js: tunable numbers go in P
var P = [1.2, 0.6, 0.8];
function think(s) {
	var out = [];
	// Return one number in [-1, 1] per actuator. Use the count from `inspect`.
	for (var i = 0; i < 8; i++) out.push(P[1] * Math.sin(6.2832 * P[0] * s.t + P[2] * i));
	return out;
}
```

```sh
node creature.mjs evaluate "<challenge-url>" brain.js --json
node creature.mjs evaluate "<challenge-url>" brain.js --telemetry-file trace.json --json
```

The score is the forward displacement in metres; backwards is negative. Runs
are deterministic, so evaluate each brain once. The trace records position,
tilt, commands, joint angles and contacts per brain tick: summarize it with a
script instead of reading it whole.

## 4. Search

`optimize` tunes the numbers in `var P = [...]` on all CPU cores and saves the
best brain:

```sh
node creature.mjs optimize "<challenge-url>" brain.js --seconds 30 --out brain.best.js
```

Tuning only gets the most out of one idea. Better structures usually win by
more: try different gaits, sensor feedback, rolling or hopping, and tune each.

For your own search scripts, import the same file:

```js
import { decodeChallenge, createEvaluatorPool } from './creature.mjs';

const pool = await createEvaluatorPool(decodeChallenge(url));
const results = await pool.evaluateBatch([sourceA, sourceB]); // results[i].score
await pool.dispose();
```

## 5. Return the solution URL

```sh
node creature.mjs share "<challenge-url>" brain.best.js
```

Stop when progress stagnates. Give the user the complete solution URL that
`share` prints, unshortened, together with its score and a sentence on how the
creature moves. The brain must be at most 2,048 bytes compressed; `share` warns
if it is larger.
