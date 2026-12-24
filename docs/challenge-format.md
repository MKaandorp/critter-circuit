# Challenge and URL format

Everything about a challenge, and optionally a brain, lives in the URL
fragment. There is no server, database or preset lookup: even the built-in
challenges are shared as self-contained segments.

```
Challenge:  https://site/#/2/WORLD/CREATURE
Solution:   https://site/#/2/WORLD/CREATURE/BRAIN
```

| Segment    | Content                                      | Compressed limit | Decompressed limit |
| ---------- | -------------------------------------------- | ---------------- | ------------------ |
| `2`        | format version                               | –                | –                  |
| `WORLD`    | world, objective, simulation settings, seed  | 512 B            | 8 KiB              |
| `CREATURE` | anatomy, joints, actuators, sensors, visuals | 1,024 B          | 16 KiB             |
| `BRAIN`    | JavaScript source (UTF-8)                    | 2,048 B          | 64 KiB             |

Each segment is serialized independently, compressed with raw DEFLATE
(level 9, `fflate`) and encoded as unpadded Base64URL (`A–Z a–z 0–9 - _`).
Segments can be swapped without re-encoding the others. The CLI's `share` and
the website always write the canonical form, so nothing else that was in a link
is passed on.

The text before `#` (the site) is ignored when decoding. Bare fragments such
as `#/2/…` are accepted everywhere.

## Version

The version segment pins the serialization format, the physics engine build
(`@dimforge/rapier3d-deterministic-compat@0.21.0`), the sandbox
(`quickjs-emscripten@0.32.0`) and the simulation rules. Any change that could
alter a decoded definition or a simulation result must introduce a new
version; old versions must then keep their exact behaviour or be rejected
with a clear message. Unknown versions are rejected.

Version 2 removed the names of bodies and joints. Version 1 links still open and
score the same, but their names are ignored: brains no longer see them in `init`,
and species got another name because it follows from the code.

## Text

Links are made by strangers and read by AI agents, which could mistake text in a
link for instructions. That is why worlds and creatures contain no free text at
all: only numbers, colors and fixed words. Keep it that way when adding fields.
Error messages about a link say where a mistake is but never quote it.

A brain is code and can hold any text. The CLI hides the logs and error messages
of a brain that comes from a link, and `extract` removes comments, renames
variables and drops strings (`apps/cli/clean-brain.ts`); `--raw` skips that. An
agent that decodes a link itself still sees everything.

## Canonical serialization

World and creature segments contain JSON in canonical form:

1. the definition is validated and normalized (defaults filled in, numbers
   rounded to 4 decimals, angles in degrees to 2 decimals, colors lowercased);
2. every property equal to its default is omitted;
3. properties appear in schema order.

Two definitions that describe the same challenge therefore have identical
canonical text, and the **challenge identity** (`challengeId`, shown by
`creature inspect`) is a hash of the canonical world and creature. It does
not depend on how a segment was compressed or on the site in the URL.

The website and CLI also derive a **name and colour** (`packages/identity`), as
in "a Mosswump named Pipkin". The species follows from the canonical creature
code, the individual's name and colour from the brain source. Courses get a name
from their canonical code too, such as "Crooked Ridge". Names can't be
chosen. The colours in the creature definition set the
light and dark parts, the brain sets the hue.

Scores are never stored in URLs; they are always recomputed.

## Coordinates and units

Right-handed, **+Y up**, **+X forward** (objective heading 0°), **+Z right**.
Metres, kilograms, seconds. Angles in definitions are **degrees**; angles in
the brain API are **radians**. Euler rotations are applied X, then Y, then Z
(extrinsic).

## World

All fields are optional; defaults are shown.

```jsonc
{
	"gravity": 9.81, // m/s², along -Y
	"seed": 1, // seeds procedural obstacles and Math.random in brains
	"sim": {
		"physicsHz": 120, // fixed timestep 1/physicsHz
		"brainHz": 30, // must divide physicsHz
		"duration": 10, // simulated seconds
		"solverIterations": 4, // Rapier substeps
		"pgsIterations": 2 // Rapier internal PGS iterations
	},
	"ground": { "friction": 1, "restitution": 0, "gaps": [], "color": "#9fd8a4" },
	"start": [0, 0, 0, 0], // spawn point x, y, z on the surface + yaw (deg)
	"objective": { "type": "forward", "heading": 0 },
	"obstacles": [],
	"sky": "#bfe3ff"
}
```

The ground is a slab spanning x ∈ [-30, 150], z ∈ [-40, 40] with its top at
y = 0. `gaps` cut it along X (`[[startX, endX], …]`); a pit floor 2 m below
catches anything that falls in.

### Obstacles

Use a `box` for walls: long boxes along X keep creatures from walking around
the other obstacles.

| `type`     | Fields (defaults)                                                                         | Builds                                                                   |
| ---------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `box`      | `pos`, `size` (full edges), `rot` ([0,0,0]), `friction` (1), `restitution` (0), `color`   | a static box                                                             |
| `ramp`     | `x`, `length`, `rise`, `width` (6), `top` (5), `friction`, `color`                        | an incline from (x, 0) to (x+length, rise), then a flat top `top` m long |
| `platform` | `x`, `length`, `height`, `width` (6), `friction`, `color`                                 | a raised block from x to x+length                                        |
| `steps`    | `x`, `count`, `depth`, `height`, `width` (6), `friction`, `color`                         | `count` steps, each `height` higher                                      |
| `scatter`  | `x0`, `x1`, `width` (4), `count`, `size` ([0.08, 0.25]), `height` ([0.02, 0.08]), `color` | seeded random low blocks                                                 |

`scatter` uses the world seed with a fixed PRNG (mulberry32), so it is
reproducible. At most 64 obstacle definitions and 256 static boxes after
expansion.

## Objective

The format implements `forward`:

> **score** = (final centre of mass − initial centre of mass) · forward
> direction, after exactly `duration` simulated seconds.

The centre of mass is mass-weighted over all bodies. The initial value is
taken at spawn, before the first physics step. Moving backwards is negative;
sideways motion and path length do not count.

## Creature

```jsonc
{
	"bodies": [
		/* 1–24 */ {
			"shape": "box", // "box" | "sphere" | "capsule"
			"size": [0.36, 0.12, 0.28], // box: full edges; sphere: [radius]; capsule: [radius, cylinder length] along local Y
			"mass": 0.6, // kg; inertia follows from shape and mass
			"pos": [0, 0, 0], // centre, creature frame
			"rot": [0, 0, 0], // degrees (default)
			"friction": 0.9, // default
			"restitution": 0.05, // default
			"color": "#ff9e5e" // default
		}
	],
	"joints": [
		/* 0–32 */
		{
			"type": "hinge",
			"parent": 0,
			"child": 1,
			"at": [0.13, -0.04, -0.165], // shared anchor, creature frame
			"axis": [0, 0, 1], // creature frame; right-hand rule
			"min": -45,
			"max": 45, // degrees, relative to the spawn pose
			"torque": 4, // N·m, max servo torque
			"speed": 8, // rad/s, max servo slew rate
			"stiffness": 15, // N·m/rad
			"damping": 0.5
		}, // N·m·s/rad
		{ "type": "fixed", "parent": 0, "child": 9, "at": [-0.2, 0, 0] }
	],
	"sensors": {
		// defaults shown
		"a": true,
		"v": true,
		"g": true,
		"w": true,
		"d": true,
		"c": [], // body indices with contact sensors
		"r": [] // [{ "body": 0, "from": [0.18,0,0], "dir": [1,-0.3,0], "range": 2 }],
		"acc": false, // acceleration of the root body
		"load": [] // body indices with load sensors (contact force)
	},
	"eyes": [{ "body": 0, "at": [0.18, 0.035, -0.065], "radius": 0.035 }] // visual only
}
```

Body 0 is the root: it can't be a child, and the `g`, `w`, `d` and `acc` sensors are
measured in its frame. Every hinge joint is an actuator; actuator order is
the order of hinge joints in `joints`.

The definition gives one shared anchor `at` per joint; the local attachment
points on parent and child are derived from it (and reported by `creature
inspect`). This is a deliberate deviation from "two local attachment points":
a single anchor can't describe a joint whose halves start apart, which would
otherwise snap together at t = 0 and inject energy.

### Validation

Untrusted definitions are validated before any physics object exists:

- schema: types, ranges, required fields, unknown properties (catches typos);
- `size` arity per shape;
- joints: indices exist, parent ≠ child, root is never a child, each body has
  at most one parent joint (a tree), every body connected to the root,
  non-zero axes, `min ≤ 0 ≤ max`;
- each anchor lies within 3 cm of both bodies' surfaces;
- sensors and eyes reference existing bodies;
- at spawn (checked with Rapier's exact shape queries): no two non-jointed
  bodies overlap by more than 2 mm, and no body starts inside the
  environment;
- resource limits: 24 bodies, 32 joints, 16 distance sensors, masses
  0.01–50 kg, sizes 0.01–4 m, torque ≤ 200 N·m, speed ≤ 40 rad/s.

Jointed parent/child pairs don't collide with each other; all other body
pairs do (self-collision is on).

## Built-in challenges

`creature challenges` prints self-contained URLs for every combination of:

- worlds: **flat**, **uphill** (an 8° ramp from x = 1.5 m),
  **course** (scattered pebbles, low steps and a ledge, between walls);
- creatures: **quadruped** (8 actuators), **tripod** (three radial
  legs, 6 actuators), **snake** (legless, 6 segments, 5 actuators with
  alternating yaw/pitch axes), **biped** (two jumping legs and a tail, 7 actuators,
  senses acceleration and the load on its feet).

The CLI selects them by these ids (`--world uphill --creature biped`). What
players see are the derived names.

Measured compressed sizes: worlds 24–183 B, creatures 420–511 B.
