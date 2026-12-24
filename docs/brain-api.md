# Brain API

A brain is a JavaScript program that defines a global `think` function and,
optionally, a global `init` function. It runs inside a QuickJS sandbox, both
in the browser and in the CLI, and the same brain always produces the same
result.

```js
function init(creature) {
	// Optional. Called once, before the first think().
}

function think(s) {
	// Required. Called brainHz times per simulated second (30 by default).
	// Return one command in [-1, 1] per actuator.
	return [Math.sin(s.t * 6), Math.cos(s.t * 6) /* , ... */];
}
```

`think` may also be declared as `const think = (s) => ...`. Brains are plain
scripts, not modules: don't use `import`/`export` in `.js` brains. (The CLI
strips `export` from `.ts` brains for you.)

## Timing

| Quantity     | Default | Notes                                                                               |
| ------------ | ------- | ----------------------------------------------------------------------------------- |
| Physics rate | 120 Hz  | fixed timestep of 1/120 s                                                           |
| Brain rate   | 30 Hz   | `think` runs before physics steps 0, 4, 8, …; the commands hold for 4 physics steps |
| Duration     | 10 s    | 300 `think` calls; the score is measured after exactly 1200 physics steps           |

The first call has `s.t === 0` and sees the spawn pose.

## The state object `s`

Only the sensors enabled in the creature definition are present. Run
`creature inspect <url>` to see exactly which ones a challenge provides and in
what order.

| Field  | Type      | Unit  | Meaning                                                                   |
| ------ | --------- | ----- | ------------------------------------------------------------------------- |
| `t`    | number    | s     | elapsed simulated time                                                    |
| `dt`   | number    | s     | controller timestep (1 / brainHz)                                         |
| `a`    | number[]  | rad   | joint angles, **actuator order**                                          |
| `v`    | number[]  | rad/s | joint angular velocities, actuator order                                  |
| `c`    | number[]  | 0/1   | contact sensors, in the order listed by `creature.sensors.c`              |
| `g`    | [x, y, z] | unit  | gravity direction in the root body's frame; `[0, -1, 0]` when level       |
| `w`    | [x, y, z] | rad/s | root body angular velocity in its own frame                               |
| `d`    | [x, y, z] | unit  | direction of the objective in the root body's frame                       |
| `r`    | number[]  | m     | distance sensors; equal to the sensor's range when nothing is hit         |
| `acc`  | [x, y, z] | m/s²  | acceleration of the root body in its own frame, without gravity           |
| `load` | number[]  | N     | force from the environment on each limb listed by `creature.sensors.load` |

### Coordinate systems and sign conventions

- World: right-handed, **+Y up**. An objective heading of 0° is **+X**
  ("forward"); **+Z is to the right**.
- Creature frame: the frame the creature is defined in. Body 0 is the
  **root**; `g`, `w` and `d` are expressed in the root body's local frame,
  which coincides with the creature frame at spawn (yaw 0).
- Joint angle: rotation of the child body relative to the parent body about
  the joint axis, **right-hand rule**, measured from the spawn pose (0 at
  spawn). For the quadruped, every hinge axis is +Z, so a positive hip angle swings
  the foot **forward** (+X).
- Angular velocity `v[i]` uses the same sign as `a[i]`.
- `acc` and `load` are means over the time since the previous `think`, so a
  short impact between two calls is not missed. Both are 0 on the first call.
- `acc` is how fast the root body is speeding up or slowing down, not its
  speed: about `[0, 0, 0]` at rest or at constant speed, and about 9.81
  downwards in free fall. As in animals, there is no sensor for speed or
  position; a brain can estimate them by adding up `acc` over time.
- `load` is 0 for a limb in the air. Standing still, the loads of all
  supporting limbs add up to the creature's weight.
- Contacts report 1 when the body touches the environment (ground or
  obstacles) within 5 mm. Touching another part of the creature does not count.

## Commands

Return an array (or typed array) with one number per actuator, in actuator
order (`creature.actuators`, or `creature inspect`).

Each command maps **linearly** onto the joint's range:

```
target = min + (command + 1) / 2 * (max - min)
```

so `-1` targets the minimum angle, `+1` the maximum and `0` the middle (the
spawn pose for all built-in creatures, whose ranges are symmetric).

The target is then followed by a position servo with the joint's stiffness and
damping, limited by its maximum torque. The servo target slews towards the
commanded angle at most at the joint's maximum speed. Commanding a target does
not mean reaching it: gravity, contacts and the torque limit all fight back.

### Invalid commands (predictable handling)

| Returned value                                      | Treated as |
| --------------------------------------------------- | ---------- |
| `NaN`, `undefined`, missing entries, non-numbers    | `0`        |
| `> 1`, `+Infinity`                                  | `1`        |
| `< -1`, `-Infinity`                                 | `-1`       |
| a non-array (e.g. `undefined`, a number, an object) | all zeros  |
| extra entries                                       | ignored    |

Every replaced value is counted in `invalidOutputs` in the evaluation result.

### Errors

| Situation                                                          | Result `status`                              | Effect                                                                                                |
| ------------------------------------------------------------------ | -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| syntax error, missing `think`, exception in `init` or at top level | `brain-error`                                | no simulation runs; `score` is 0 and should be ignored                                                |
| exception in `think`                                               | `brain-fault`                                | from that tick on, all commands are 0 for the rest of the run; the score is still the physical result |
| CPU budget exceeded                                                | `brain-fault` (or `brain-error` during init) | as above                                                                                              |
| out of memory                                                      | `brain-fault` / `brain-error`                | as above                                                                                              |

`error` contains `kind`, `message` (with `brain.js:line:column` when known)
and `t`, the simulated time of the failure.

## `init(creature)`

`creature` describes the anatomy in brain-API terms. `parent`, `child`, `body` and
the entries of `c` and `load` are indices into `bodies`:

```js
{
  bodies: [{ index, shape, size, mass }, ...],
  actuators: [{ index, parent, child, axis, min, max, maxTorque, maxSpeed }, ...], // min/max in radians
  sensors: { a: 8, v: 8, c: [2, 4, ...], g: true, w: true, d: true, r: [{ body, from, dir, range }] },
  brainHz: 30, dt: 0.0333, duration: 10,
  objective: { type: "forward", heading: 0 }
}
```

TypeScript types for all of this are in
[`examples/brains/brain-api.d.ts`](../examples/brains/brain-api.d.ts).

## Memory and state

Variables persist between `think` calls within one simulation, so state
machines, filters, PID integrators, CPG oscillators and small neural networks
all work. Every simulation starts with a brand-new interpreter: nothing
survives from one evaluation to the next.

## Sandbox environment

The brain runs in QuickJS (ES2023) with:

- no DOM, `window`, `fetch`, network, filesystem, `process`, `require`, timers
  or `Date`;
- `Math.random()` replaced by a PRNG seeded from the world seed, so it is
  reproducible;
- `console.log/info/warn/error` captured (first 50 lines, 300 characters
  each), prefixed with the simulated time;
- no access to the physics engine or host application: the only inputs are
  `init`'s argument and `think`'s state.

## Limits

| Limit                          | Value                                 |
| ------------------------------ | ------------------------------------- |
| Brain in a shared URL          | 2,048 bytes after DEFLATE compression |
| Brain source evaluated locally | 256 KiB                               |
| Memory                         | 32 MiB                                |
| Stack                          | 128 KiB (~700 nested calls)           |
| CPU per `think` call           | 60 ticks                              |
| CPU for top level + `init`     | 2,000 ticks                           |
| CPU per evaluation             | 6,000 ticks                           |
| Wall-clock watchdog            | 10 s per evaluation (safety net only) |

A _tick_ is one QuickJS interrupt poll, which happens after a fixed amount of
interpreter work (about 3,300 iterations of a simple loop, roughly 0.4 ms on a
laptop). Because ticks count work rather than time, budget overruns are
deterministic: a brain that fits on one machine fits everywhere. The
wall-clock watchdog only exists to stop pathological code and is not part of
normal results. `brainCpuTicks` in each result shows how much budget you used.

Write brains in plain ES5/ES2015 style for the smallest compressed size;
comments and long names count against the 2,048-byte URL budget.
