# Project: Critter Circuit

Build a browser-based 3D creature locomotion competition platform.

Participants use their own AI coding agents to develop JavaScript
controllers (called "brains") that teach virtual creatures how to move
and complete challenges.

The primary purpose of this project is to demonstrate the power of
short, automated feedback loops in AI-assisted engineering.

The platform should also be entertaining to watch, easy to share,
and suitable for competitions between different AI coding agents.

## 1. Core concept

A challenge consists of:

- A world
- A creature
- An objective
- Simulation settings

A solution consists of:

- A challenge
- A brain

Participants receive exactly the same challenge and compete to
develop the most effective brain.

The intended workflow is:

1. An AI agent receives a challenge URL.
2. It inspects the creature, environment and objective.
3. It writes a JavaScript brain.
4. It runs a headless physics simulation.
5. It analyzes the results and telemetry.
6. It improves its implementation.
7. It repeats this process autonomously.
8. It returns a shareable URL containing its best solution.

The AI agent is external to the platform. Do not integrate any LLM
APIs into the website.

## 2. Technology stack

Use:

- SvelteKit
- Svelte 5 with runes
- TypeScript with strict mode
- @sveltejs/adapter-static
- Three.js and Threlte for rendering
- Rapier 3D using WebAssembly for physics
- Node.js for the CLI
- QuickJS compiled to WebAssembly for sandboxed brain execution
- fflate or equivalent for compression
- Vitest for automated testing
- Playwright for browser integration testing

Use current stable, compatible versions.

The complete website must be deployable as a static website on
Cloudflare Pages.

No backend, database, authentication, API keys or external services
should be required.

## 3. Architecture

Separate simulation, rendering, brain execution, serialization and
evaluation into independent modules.

Suggested monorepo structure:

apps/
  web/
  cli/

packages/
  simulation/
  brain-runtime/
  serialization/
  challenges/
  shared/

examples/
  brains/

docs/
  brain-api.md
  challenge-format.md
  optimization.md

AGENTS.md

The simulation engine must:

- Be independent of Svelte and Three.js.
- Run in both Node.js and the browser.
- Support headless execution.
- Support replay recording.
- Use identical physics and evaluation logic in both environments.
- Be usable directly from optimization scripts.

Rendering must never influence simulation results.

Avoid unnecessary abstractions and dependencies.

## 4. Physics simulation

Use genuine 3D rigid-body physics with Rapier.

Creatures must move as a consequence of physical interactions
between their bodies, joints and the environment.

Do not fake locomotion or apply artificial forward movement.

Creatures must be capable of:

- Walking
- Crawling
- Jumping
- Rolling
- Falling over
- Sliding
- Recovering from falls
- Discovering unconventional movement strategies

Do not artificially stabilize creatures or automatically keep
them upright.

Allow unexpected solutions to emerge naturally.

Initial simulation settings:

- Physics frequency: 120 Hz
- Brain frequency: 30 Hz
- Simulation duration: 10 seconds
- Gravity: 9.81 m/s²
- Fixed simulation timestep
- Configurable solver settings

Use reasonable joint limits, motor strength, damping, friction,
mass and collision settings.

Avoid physically implausible energy injection and unstable
joint configurations.

Document all simulation assumptions.

## 5. Determinism

Reproducibility is a fundamental requirement.

The same challenge and brain should produce the same result
regardless of rendering speed or whether the simulation is
executed through the browser or CLI.

Use:

- A deterministic Rapier build where available
- Fixed timesteps
- Seeded randomness
- Stable body creation order
- Stable sensor and actuator ordering
- Versioned simulation settings
- Deterministic brain execution
- No dependency on wall-clock time

Investigate cross-platform determinism limitations and document
them honestly.

Include automated tests comparing browser and Node.js results.

Never trust a score embedded in a URL. Always calculate the score
from the simulation.

## 6. Creature definition

Create a generic, data-driven creature definition.

Do not hardcode the physics engine around a quadruped.

A creature consists of:

- Body parts
- Joints
- Actuators
- Sensors
- Initial position and orientation
- Visual properties

Supported body shapes for the MVP:

- Box
- Sphere
- Capsule

Body parts should support:

- Dimensions
- Mass
- Position
- Orientation
- Friction
- Restitution
- Color

Supported joints:

- Fixed joints
- Motorized hinge joints

Each motorized hinge defines:

- Parent body
- Child body
- Local attachment points
- Rotation axis
- Minimum angle
- Maximum angle
- Maximum torque
- Maximum velocity
- Stiffness
- Damping

Implement generic support for creatures with arbitrary numbers
of body parts and actuators within reasonable resource limits.

Validate creature definitions before simulation.

Prevent invalid initial intersections and unstable configurations.

## 7. Initial creatures

Implement three distinct creatures.

### Pebble

A small quadruped.

- One central body
- Four legs
- Two motorized joints per leg
- Eight actuators

Designed to be relatively easy to get moving.

### Tripod

A creature with three legs distributed around a central body.

- Three legs
- Two motorized joints per leg
- Six actuators
- Radial symmetry

Designed to encourage unconventional walking patterns.

### Noodle

A snake-like creature.

- Multiple connected body segments
- Alternating hinge axes
- No legs

Designed to require a fundamentally different locomotion strategy.

All creatures should be defined using the same generic schema.

Tune their physical properties so that meaningful locomotion
is possible without making it trivial.

## 8. World definition

Worlds must also be data-driven.

Support the following building blocks:

- Flat ground
- Static boxes
- Ramps
- Platforms
- Steps
- Gaps

World properties include:

- Gravity
- Ground friction
- Restitution
- Starting position
- Random seed
- Obstacles
- Visual appearance

For procedural terrain, use deterministic seeded generation.

For the initial MVP, prioritize:

1. Flat sprint
2. Uphill sprint
3. Small obstacle course

Keep the world format extensible.

## 9. Objectives and scoring

Implement a generic objective system.

The first objective is forward displacement.

Score = final center-of-mass position projected onto the
forward direction minus the initial center-of-mass position
projected onto that direction.

Use the mass-weighted center of the entire creature.

Measure displacement after exactly 10 simulated seconds.

Do not reward movement in the wrong direction or total distance
traveled in circles.

Additional objective types can be added later:

- Reach a target
- Complete a course
- Maximize jump height
- Minimize energy consumption
- Survive for as long as possible

Keep the MVP scoring transparent.

Do not penalize unusual movement simply because it does not
resemble natural walking.

## 10. Brain API

Brains are JavaScript implementations of a small, well-defined API.

Use JavaScript as the portable execution format.

Allow participants to develop brains using TypeScript locally
and compile them to JavaScript before evaluation and sharing.

Do not create a custom mathematical expression language.

A simple brain should look like this:

    function think(s) {
      return [
        Math.sin(s.t * 6),
        Math.cos(s.t * 6),
        Math.sin(s.t * 6 + Math.PI),
        Math.cos(s.t * 6 + Math.PI)
      ];
    }

Support an optional initialization function:

    function init(creature) {
      // Inspect anatomy and initialize brain memory.
    }

    function think(state) {
      // Return motor commands.
    }

The brain may maintain internal state between calls.

All brain memory must reset at the beginning of each simulation.

Call think() at a fixed frequency of 30 Hz.

The return value is an array containing one normalized command
per actuator.

Each command must be between -1 and 1.

Map these commands to each actuator's physical target angle.

Define predictable handling for invalid commands, missing values,
NaN, Infinity and runtime errors.

## 11. Sensory information

The brain receives only the information provided by the
creature's sensors.

Use a compact API similar to:

    interface BrainState {
      t: number;
      dt: number;
      a?: number[];
      v?: number[];
      c?: number[];
      g?: [number, number, number];
      w?: [number, number, number];
      d?: [number, number, number];
      r?: number[];
    }

Where:

- t: elapsed simulation time
- dt: controller timestep
- a: joint angles in radians
- v: joint angular velocities
- c: contact sensors
- g: gravity direction in local coordinates
- w: angular velocity in local coordinates
- d: direction towards the objective
- r: distance sensor readings

Sensors must be configurable in the creature definition.

Document:

- Units
- Coordinate systems
- Array ordering
- Sensor availability
- Actuator ordering
- Joint limits
- Sign conventions

A brain should have sufficient information to implement:

- Periodic motion
- Feedback controllers
- State machines
- PID controllers
- Balance correction
- Adaptive gaits
- Small neural networks

## 12. Sandboxed execution

Brains are untrusted code received through shared URLs.

Never execute them through eval(), new Function(), dynamic imports
or unrestricted native JavaScript execution.

Use an isolated JavaScript interpreter such as QuickJS WASM.

Run browser simulations inside a Web Worker.

Enforce:

- Memory limits
- Execution limits
- Stack limits
- Source size limits
- Simulation duration limits
- Maximum body and joint counts
- Maximum decompressed payload sizes

Brains must have no access to:

- DOM
- Browser APIs
- Network
- Filesystem
- Node.js APIs
- Physics engine internals
- Host application state
- Wall-clock time
- Unseeded randomness

Use the same sandbox in the CLI and browser.

Prefer deterministic execution budgets where possible.
Include a separate wall-clock watchdog for runaway execution.

Validate untrusted challenge definitions before creating
physics objects.

## 13. URL-based sharing

This is a central product requirement.

The entire challenge and solution must be stored in the URL.

No challenge database.
No server-side storage.
No mandatory challenge.json files.
No account system.

Use URL fragments with a structure similar to:

    https://example.com/#1.CHALLENGE

    https://example.com/#1.CHALLENGE.BRAIN

The challenge payload must include:

- World definition
- Creature definition
- Physical capabilities
- Sensors
- Objective
- Simulation settings
- Random seed
- Simulation version

The brain payload contains the executable JavaScript controller.

Even built-in challenges should generate self-contained URLs.
Do not rely exclusively on preset identifiers.

Use:

- Compact serialization
- Canonical property ordering
- Default value omission
- DEFLATE compression
- Base64URL encoding

Compress the challenge and brain separately.

Target initial compressed budgets:

- Challenge: 1,024 bytes
- Brain: 2,048 bytes

Benchmark these budgets against actual implementations and adjust
them if necessary.

Expose compressed sizes and resulting URL length in the UI.

Implement:

- Encode challenge
- Decode challenge
- Encode solution
- Decode solution
- Extract brain
- Remove brain from solution
- Replace brain while preserving challenge
- Compare challenge identity

Malformed URLs must result in helpful errors.

Preserve compatibility through explicit format versioning.

## 14. CLI

The CLI is a first-class part of the application.

It should be designed specifically for autonomous AI coding agents.

Support commands equivalent to:

    creature inspect "<challenge-url>"

    creature evaluate "<challenge-url>" brain.js

    creature evaluate "<solution-url>"

    creature evaluate "<challenge-url>" brain.ts --json

    creature evaluate "<challenge-url>" brain.js --telemetry

    creature share "<challenge-url>" brain.js

    creature extract "<solution-url>" > brain.js

    creature benchmark "<challenge-url>" brain.js

The CLI must work directly with URLs.

It should decode the URL locally without making an HTTP request.

Prefer machine-readable JSON output for agent interaction.

Example evaluation output:

    {
      "score": 8.42,
      "duration": 10,
      "forwardDisplacement": 8.42,
      "lateralDisplacement": 0.41,
      "averageSpeed": 0.842,
      "maximumSpeed": 1.31,
      "timeUpright": 0.91,
      "falls": 1,
      "simulationTimeMs": 82
    }

These are illustrative values.

Collect actual measurements.

The inspect command must provide sufficient information for an
AI agent to understand the challenge without reading source code.

Include:

- Objective
- Creature anatomy
- Body dimensions
- Joint descriptions
- Sensor ordering
- Actuator ordering
- Available sensor data
- Brain API
- Resource constraints
- Simulation settings

## 15. Programmatic optimization API

Provide an efficient TypeScript API for writing optimization
scripts without spawning a new CLI process for each experiment.

For example:

    const challenge = decodeChallenge(url);

    const evaluator = await createEvaluator(challenge);

    const result = await evaluator.evaluate(brainSource);

    console.log(result.score);

Support:

- Repeated evaluations
- Batch evaluations
- Optional telemetry
- Replay recording
- Proper resource disposal

Ensure evaluations cannot accidentally share controller state.

AI agents should be able to implement their own:

- Hill climbing
- Genetic algorithms
- Evolution strategies
- Parameter searches
- Simulated annealing
- Entirely custom optimization strategies

Optimization code does not need to fit inside the shared URL.
Only the final executable brain needs to fit.

## 16. Performance requirements

The short feedback loop is the most important technical feature.

Headless simulations must be as fast as reasonably possible.

The aspirational target is a 10-second simulation in less than
100 milliseconds on a modern computer.

Measure performance before making claims.

Provide benchmarks for:

- Physics simulation
- Brain execution
- Sandbox initialization
- Complete evaluation
- Evaluation with telemetry
- Repeated evaluations per second

Avoid allocating unnecessary objects in simulation loops.

Do not generate rendering data during headless evaluation
unless specifically requested.

Consider worker pools and parallel evaluation where useful.

Prioritize correctness, determinism and isolation over raw speed.

## 17. Website

Build a polished, playful and visually distinctive website.

The primary screen should feel like a small 3D game and
experimentation environment.

The main feature is a large interactive 3D viewport.

### Visual direction

- Charming, colorful creatures
- Rounded body shapes
- Expressive googly eyes
- Simple stylized materials
- Soft shadows
- Pleasant lighting
- Minimalist environments
- Visible distance markings
- Clear sense of scale
- Smooth camera movement
- Distinct creature silhouettes

The creatures should be entertaining to watch even when they fail.

Use actual 3D models driven by the physics simulation.

### Layout

Include:

- Compact header with project name and sharing controls
- Challenge selector
- Large 3D simulation viewport
- Brain code editor with syntax highlighting
- Simulation controls
- Score and performance metrics
- Brain API reference
- CLI instructions

Keep the interface focused.

Avoid excessive explanatory text, marketing sections, decorative
cards and unnecessary dashboards.

### Simulation controls

- Play
- Pause
- Restart
- Timeline scrubbing
- Playback speed
- Slow motion
- Orbit camera
- Follow camera
- Reset camera

Prefer recording a simulation and replaying its transforms so
that playback speed has no effect on simulation results.

Interpolate transforms smoothly between recorded frames.

### Brain editing

Users should be able to:

- Inspect the current brain
- Edit JavaScript
- Run a new simulation
- View syntax and execution errors
- Restore the previous best brain
- Inspect compressed brain size
- Copy a challenge URL
- Copy a solution URL

Do not include an automatic optimization button in the main UI.

Optimization is intentionally performed by participants and
their external AI agents.

### Competition features

Allow users to paste another solution URL and compare it against
the current solution.

If both URLs represent the same challenge, allow a simultaneous
ghost race.

Simulate each creature independently to prevent interference.

Display their respective scores and distinguish them visually.

Prioritize this feature after the core simulation and CLI work.

## 18. AI agent experience

Create an AGENTS.md that explains how an AI coding agent can
participate in the competition.

A participant should be able to provide their coding agent with
a prompt as simple as:

    Solve this challenge: <URL>

    Inspect the creature and its physical capabilities.
    Develop a brain that maximizes the score.
    Run experiments and analyze the results.
    Write your own optimization scripts if useful.
    Keep improving the solution until progress stagnates.
    Return the best shareable solution URL.

The agent should be able to discover everything else from the
CLI and documentation.

Include example brain implementations:

- A stationary brain
- A basic periodic controller
- A simple feedback-based controller

Do not include an extensively optimized winning controller.

The objective is to leave room for participants to discover
their own strategies.

## 19. Testing

Include automated tests for:

- Challenge serialization round trips
- Brain serialization round trips
- URL compatibility
- Challenge identity
- Malformed input handling
- Creature validation
- Deterministic simulation
- Brain memory reset
- Sensor ordering
- Actuator ordering
- Score calculation
- Invalid brain handling
- Execution limits
- CLI functionality
- Browser and CLI consistency
- Replay accuracy

Verify that:

- A stationary creature does not gain significant forward
  displacement without motor activity on flat ground.
- Motor commands produce physically plausible motion.
- Rendering speed does not influence scores.
- Opening a shared solution reproduces the original simulation.
- An AI agent can evaluate hundreds of candidate brains without
  restarting the application.

## 20. MVP scope and implementation order

Build this incrementally.

Phase 1:
- Project structure
- Shared simulation engine
- One flat world
- One quadruped
- Real physics
- Sandboxed JavaScript controller
- Headless evaluation
- Basic CLI

Phase 2:
- URL serialization
- Browser-based 3D rendering
- Brain editor
- Simulation playback
- Sharing

Phase 3:
- Additional creatures
- Additional worlds
- Telemetry and diagnostics
- Performance optimization
- Documentation

Phase 4:
- Ghost races
- Comparison features
- Additional visual polish

Complete and validate each phase before proceeding.

Do not spend time on:

- Global leaderboards
- Authentication
- Databases
- Multiplayer servers
- Integrated LLM APIs
- Monetization
- Complex creature editors
- Reinforcement learning infrastructure

## 21. Definition of done

The MVP is successful when:

1. I can open the static website.
2. I can see a physically simulated 3D creature.
3. I can edit its JavaScript brain.
4. I can run a simulation and receive a score.
5. I can copy a self-contained challenge URL.
6. I can give that URL to an external AI coding agent.
7. The agent can autonomously develop and evaluate solutions.
8. The agent can return a self-contained solution URL.
9. Opening that URL reproduces the creature, world, brain
   and simulation.
10. Another participant can attempt to beat that solution.

## 22. Working instructions

Start by reviewing the requirements and investigating the
technical feasibility of the proposed stack.

Pay particular attention to:

- Rapier determinism
- QuickJS performance
- Secure execution of untrusted JavaScript
- Browser and Node.js compatibility
- URL size constraints
- Headless simulation performance

Build small technical prototypes to validate significant
uncertainties before committing to an architecture.

Make reasonable engineering decisions independently.

Document important decisions and deviations from this specification.

Do not silently replace difficult requirements with mocked,
simplified or fake implementations.

If performance targets are unrealistic, report measured results
and investigate improvements.

Continue implementing, testing and improving the project until
the MVP is functional.

The most important outcome is a fast, reproducible feedback loop
that allows AI agents to discover interesting physical behavior.

## URL format amendment

Use the following URL structure:

Challenge:
https://example.com/#/1/WORLD/CREATURE

Solution:
https://example.com/#/1/WORLD/CREATURE/BRAIN

Each segment must be independently serialized, compressed
using DEFLATE and encoded using unpadded Base64URL.

The version segment determines the serialization format,
physics engine version and simulation rules.

Enforce the following compressed size limits:

- World: 512 bytes
- Creature: 1,024 bytes
- Brain: 2,048 bytes

The world segment includes the objective, simulation settings
and random seed.

The creature segment includes its complete anatomy, physical
properties, capabilities, sensors and actuators.

Provide a live size indicator for each segment in the UI
and CLI, including remaining capacity and total URL length.

Enforce additional decompressed size and complexity limits
to prevent excessive resource consumption.

Ensure each segment can be independently replaced without
requiring re-encoding of the other segments.