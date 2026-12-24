# Architecture, decisions and simulation assumptions

## Layout

```
packages/
  shared/          deterministic math (trig from basic IEEE ops), format version, limits
  challenges/      schema, validation, canonical form, presets, obstacle expansion
  serialization/   DEFLATE + Base64URL codec, URL encode/decode/replace, identity, sizes
  brain-runtime/   QuickJS sandbox (limits, seeded Math.random, console capture)
  simulation/      Rapier world builder, simulation loop, sensors, scoring,
                   replay/telemetry, evaluator API, Node worker-thread pool
apps/cli/          `creature` CLI (runs from source via Node type stripping)
src/               SvelteKit website (static), Threlte/Three.js rendering, Web Worker
examples/brains/   stationary, periodic, feedback example brains + TS types
tests/             Playwright end-to-end tests (browser vs Node consistency)
```

`simulation` depends on `challenges`, `brain-runtime` and `shared`; it knows
nothing about Svelte or Three.js. The website and the CLI call exactly the
same `createEvaluator`. Rendering only ever reads recorded transforms.

### Deviations from the suggested structure

- **No `apps/web`.** The SvelteKit app stays at the repository root where the
  template put it; moving it would only add configuration. `src/` is the web
  app.
- **No per-package `package.json` or build step.** The packages are plain
  TypeScript directories imported by relative path with `.ts` extensions.
  Vite bundles them for the browser; Node 22.18+ runs them directly with
  built-in type stripping (the code avoids enums/namespaces:
  `erasableSyntaxOnly`). This keeps the CLI zero-build and the agent loop
  short.
- **Joint anchors.** One shared anchor per joint instead of two local points;
  see challenge-format.md.

## Simulation pipeline

1. Validate and normalize the world and creature (schema + semantic checks).
2. Build a Rapier world in a fixed order: static boxes (in expansion order),
   creature bodies (definition order), joints (definition order). Check spawn
   intersections with exact shape queries.
3. Compile the brain in a fresh QuickJS runtime and call `init`.
4. For each physics step `k` of `duration × physicsHz`:
   - if `k` is a multiple of `physicsHz / brainHz`: read sensors, call `think`,
     sanitize commands, map them to target angles, sample metrics;
   - move each servo target towards its commanded angle by at most
     `speed × dt`;
   - update joint motors and step the world.
5. Score from the final centre of mass; free the world and the sandbox.

Replay frames are recorded every 2 physics steps (60 Hz). The browser plays
them back with linear/slerp interpolation at any speed; playback never feeds
into the physics.

## Physics assumptions

- **Engine:** Rapier 0.21 (`@dimforge/rapier3d-deterministic-compat`),
  impulse-based solver with soft constraints. Gravity 9.81 m/s² along −Y.
- **Timestep:** fixed 1/120 s, 4 solver substeps × 2 PGS iterations.
- **Bodies:** dynamic rigid bodies with one primitive collider each (box,
  sphere, capsule), mass set explicitly and inertia derived from the shape.
  Bodies never sleep. No linear or angular damping, no CCD.
- **Contacts:** friction and restitution per collider, combined with Rapier's
  default rule (average). Ground friction 1.0, creature friction 0.9 by
  default. Parent/child bodies of a joint don't collide; all other pairs do.
- **Joints:** Rapier revolute impulse joints with both local frames set from
  one world-space joint frame, so the initial joint angle is exactly zero for
  any body orientation. Limits are enforced by the solver.
- **Actuators:** Rapier's force-based position motor (an implicit spring-
  damper: τ ≈ k·(target − angle) − d·ω) with `setMotorMaxForce` = max torque.
  The target slews at the joint's maximum speed. The motor acts between the
  two bodies only: equal and opposite, no external force, no artificial
  forward push, no upright stabilization.
- **Sensors:** computed from body states with deterministic arithmetic. Joint
  angles are the twist of the child joint frame relative to the parent joint
  frame about the hinge axis; joint velocity is the relative angular velocity
  projected on the axis. Rays ignore the creature itself.

### Creature tuning

The stationary brain must not creep. With the original light limbs
(0.1–0.15 kg) under stiff servos (25–30 N·m/rad), the PGS solver did not
converge in 4 iterations: a frozen, stressed pose slid at ~0.15 m/s on flat
ground (−1.5 m in 10 s). A 20×4-iteration reference run confirmed it was
non-convergence (drift exactly 0). The fix was in the creature design and
solver budget, not a hack: heavier limbs (better mass ratios), softer servos
(12.5–15 N·m/rad, which still hold the pose) and 2 PGS iterations. Measured
stationary drift is now ≤ 3 mm (quadruped), < 1 mm (tripod) and 15 mm sideways
(snake) over 10 s; a test enforces < 2 cm forward. More solver iterations
would reduce residual error further at a proportional cost; `sim` makes this
configurable per world.

## Determinism

What we rely on:

- Rapier's `-deterministic` build, compiled with `enhanced-determinism`
  (software implementations of transcendental functions, no FMA, no SIMD),
  which Dimforge documents as cross-platform bit-identical for the same
  version and the same sequence of API calls.
- WebAssembly floating point is IEEE-754 with fixed semantics (NaN bit
  patterns aside), so the same WASM binary computes the same results in V8,
  SpiderMonkey and JavaScriptCore.
- QuickJS is also WASM, including its `Math.sin` etc. (musl libm compiled
  into the module), so brain arithmetic is identical everywhere.
- Host-side code that influences physics (spawn placement, Euler angles,
  servo slewing, joint-angle sensing) uses only `+ − × ÷ √`, which are
  correctly rounded in every JS engine. Transcendentals come from
  `packages/shared/math.ts` (Taylor-series `dsin/dcos/datan2`), never from
  `Math.sin`, whose last bit differs between engines.
- Numbers cross into QuickJS as JSON using shortest round-trip formatting, so
  they arrive bit-exact.
- Fixed timestep, fixed creation order, seeded PRNGs (mulberry32) for
  procedural obstacles and `Math.random`, no wall-clock input. CPU budgets
  count interpreter work (QuickJS interrupt polls), not time.

How it is verified:

- unit tests: repeated evaluations give bit-identical scores, telemetry and
  replay buffers; recording options don't change scores;
- end-to-end tests: Chromium (Web Worker) and Node.js produce **bit-identical**
  scores for all three creatures across three worlds;
- `creature benchmark` reports `deterministic: true` when all runs agree.

Known limitations, stated honestly:

- Cross-_browser_ (Firefox, Safari) and cross-_CPU_ (x86 vs ARM) equality is
  expected from the above but only Chromium and Node on ARM64 macOS were
  tested here. Add Playwright projects for Firefox/WebKit to extend coverage.
- Determinism is per format version: upgrading Rapier or QuickJS may change
  results, which is why both are pinned to the URL version.
- The wall-clock watchdog (10 s) is non-deterministic by nature. It only
  fires for code that would already exceed the deterministic CPU budget on
  any reasonable machine.
- If a host-level failure ever escapes the sandbox (e.g. a native stack
  overflow), the QuickJS module is discarded and reloaded; the evaluation is
  reported as a `brain-fault`.

## Security model

Brains and challenge definitions come from untrusted URLs.

- Brains never run in the host engine: no `eval`, `new Function` or dynamic
  import. QuickJS runs inside WebAssembly with its own heap; the only host
  function exposed is the console sink. `Date` is removed, and the
  interpreter has no I/O capabilities at all.
- In the browser, simulation runs in a dedicated Web Worker, so even a slow
  brain cannot block the page.
- Limits: source size (2 KiB compressed in URLs, 256 KiB locally), memory
  (32 MiB), stack (128 KiB), deterministic CPU budgets, wall-clock watchdog,
  duration ≤ 30 s, body/joint/obstacle counts, decompressed segment sizes
  (streaming inflate with a hard cap against decompression bombs).
- AI agents read what the CLI prints, so links can't carry text to them: see
  "Text" in [challenge-format.md](challenge-format.md).
- Definitions are fully validated (strict schema, no unknown properties)
  before any physics object is created.

## URL size budgets

Measured with the built-in content: worlds 24–183 B (limit 512), creatures
420–511 B (limit 1,024), the default editor brain 233 B and the example
brains 134–681 B (limit 2,048), comments included. Solution URLs for the
examples are 930–1,660 characters, well within what browsers, chat apps and terminals
handle. The budgets in the specification were kept.

## Performance notes

Physics is ~80% of evaluation time. The headless loop allocates little (sensor
JSON strings and Rapier's small vector objects); rendering data is only
generated when `replay` is requested. Options considered and not taken:

- the SIMD Rapier build is faster but not cross-platform deterministic;
- reusing a world via snapshots would save < 1 ms per evaluation (world build
  is 0.6 ms) at the cost of complexity;
- passing state to QuickJS as a typed array instead of JSON would save a few
  ms per evaluation; JSON keeps the sandbox boundary simple and exact.

Parallelism (worker threads in Node, one worker per simulated creature in the
browser) is the main lever, and is implemented.
