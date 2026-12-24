/**
 * Format version and resource limits.
 *
 * The format version is the first URL segment. It pins the serialization
 * format, the physics engine build and the simulation rules. Changing any of
 * those in a way that alters results requires a new version number.
 */

export const FORMAT_VERSION = 2;
export const PHYSICS_ENGINE = '@dimforge/rapier3d-deterministic-compat@0.21.0';
export const SANDBOX_ENGINE = 'quickjs-emscripten@0.32.0 (release-sync)';

export const LIMITS = {
	/** Compressed (DEFLATE) byte budgets per URL segment. */
	compressed: { world: 512, creature: 1024, brain: 2048 },
	/** Decompressed byte limits per URL segment (zip-bomb protection). */
	decompressed: { world: 8 * 1024, creature: 16 * 1024, brain: 64 * 1024 },
	/** Raw brain source accepted for local evaluation (CLI / API). */
	maxBrainSourceBytes: 256 * 1024,
	maxBodies: 24,
	maxJoints: 32,
	maxObstacles: 64,
	/** Total static boxes after expanding generators (steps, scatter, gaps). */
	maxStaticBoxes: 256,
	maxRaySensors: 16,
	maxEyes: 16,
	maxDuration: 30,
	minPhysicsHz: 60,
	maxPhysicsHz: 480,
	minBrainHz: 1,
	maxSolverIterations: 16,
	/** Physical sanity bounds for body parts. */
	minSize: 0.01,
	maxSize: 4,
	minMass: 0.01,
	maxMass: 50,
	maxTorque: 200,
	maxJointSpeed: 40,
	maxStiffness: 2000,
	maxDamping: 200,
	maxFriction: 3,
	/** QuickJS sandbox limits. */
	sandbox: {
		memoryBytes: 32 * 1024 * 1024,
		/**
		 * QuickJS stack. Must stay well below the host's native stack, because
		 * WebAssembly frames share it; 128 KiB allows ~700 nested JS calls.
		 */
		stackBytes: 128 * 1024,
		/**
		 * Deterministic CPU budgets, counted in QuickJS interrupt checks.
		 * QuickJS polls the interrupt handler after a fixed amount of bytecode
		 * work, so these counts are reproducible across machines. One tick is
		 * roughly 3,300 iterations of a simple loop (~0.4 ms on a laptop).
		 */
		initBudget: 2000,
		thinkBudget: 60,
		totalBudget: 6000,
		/** Wall-clock watchdog for the whole evaluation (non-deterministic safety net). */
		watchdogMs: 10000,
		maxLogLines: 50,
		maxLogLineLength: 300
	}
} as const;
