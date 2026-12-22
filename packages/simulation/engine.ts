/**
 * The simulation loop: physics at a fixed timestep, the brain at a fixed
 * lower frequency, sensors read from the physics state, commands mapped to
 * servo targets. No wall-clock time is used for anything except the
 * reported timing measurements.
 */

import type { Challenge } from '../challenges/index.ts';
import { BrainError, BrainSandbox, type SandboxLimits } from '../brain-runtime/index.ts';
import { datan2, qconj, qmul, qrot, qrotInv, vnorm, type Quat, type Vec3 } from '../shared/math.ts';
import { GROUP_RAY, buildWorld, type BuiltWorld } from './build.ts';
import { loadRapier, type Rapier } from './rapier.ts';
import { creatureInfo } from './info.ts';

export interface EvaluateOptions {
	/** Collect per-brain-tick telemetry (positions, commands, sensors). */
	telemetry?: boolean;
	/** Record body transforms for playback. */
	replay?: boolean;
	/** Physics steps between replay frames (default: physicsHz / 60). */
	replayEvery?: number;
	/** Override sandbox limits (for tests and benchmarks). */
	limits?: Partial<SandboxLimits>;
}

export interface BrainFailure {
	kind: string;
	message: string;
	/** Simulation time of the failure, or null if it happened before the simulation started. */
	t: number | null;
}

export interface Replay {
	/** Seconds between frames. */
	dt: number;
	frames: number;
	bodies: number;
	/** frames * bodies * 7 floats: px, py, pz, qx, qy, qz, qw. */
	data: Float32Array;
	/** Forward progress (current score) per frame. */
	progress: Float32Array;
}

export interface Telemetry {
	t: number[];
	/** Mass-weighted centre of mass per tick. */
	com: [number, number, number][];
	/** Forward displacement so far. */
	progress: number[];
	/** World-Y component of the root body's up vector (1 = upright, -1 = upside down). */
	upright: number[];
	commands: number[][];
	angles: number[][];
	contacts: number[][];
	/** Acceleration sensor, if the creature has one. */
	acc?: number[][];
	/** Load sensors, if the creature has any. */
	loads?: number[][];
}

export interface Metrics {
	score: number;
	duration: number;
	forwardDisplacement: number;
	/** Signed sideways displacement; positive = to the right of the forward direction. */
	lateralDisplacement: number;
	averageSpeed: number;
	/** Highest horizontal centre-of-mass speed over any 0.5 s window. */
	maximumSpeed: number;
	/** Horizontal path length of the centre of mass. */
	distanceTraveled: number;
	/** Fraction of brain ticks with the root body tilted less than 60 degrees. */
	timeUpright: number;
	/** Number of times the root body tipped past ~73 degrees after being upright. */
	falls: number;
	/** Highest centre-of-mass height above its starting height. */
	maxHeightGain: number;
}

export interface EvaluationResult extends Metrics {
	status: 'ok' | 'brain-fault' | 'brain-error';
	error?: BrainFailure;
	brainCalls: number;
	invalidOutputs: number;
	brainCpuTicks: number;
	simulationTimeMs: number;
	physicsTimeMs: number;
	brainTimeMs: number;
	logs: string[];
	telemetry?: Telemetry;
	replay?: Replay;
}

const UPRIGHT_THRESHOLD = 0.5; // cos(60 deg)
const FALL_THRESHOLD = 0.3; // cos(~73 deg)
const RECOVER_THRESHOLD = 0.6;
const CONTACT_DISTANCE = 0.005;

function q(r: { x: number; y: number; z: number; w: number }): Quat {
	return [r.x, r.y, r.z, r.w];
}

function v(r: { x: number; y: number; z: number }): Vec3 {
	return [r.x, r.y, r.z];
}

function num(x: number): string {
	// JSON-safe number formatting (shortest round-trip representation).
	return Number.isFinite(x) ? String(x) : '0';
}

function arr(values: ArrayLike<number>): string {
	let s = '[';
	for (let i = 0; i < values.length; i++) s += (i ? ',' : '') + num(values[i]);
	return s + ']';
}

export interface PreparedChallenge {
	R: Rapier;
	challenge: Challenge;
	info: ReturnType<typeof creatureInfo>;
}

export async function prepare(challenge: Challenge): Promise<PreparedChallenge> {
	const R = await loadRapier();
	// Validate by building once (catches spawn intersections early).
	const built = buildWorld(R, challenge);
	built.world.free();
	return { R, challenge, info: creatureInfo(challenge) };
}

/** Run one complete simulation with a fresh world and a fresh sandbox. */
export function runSimulation(
	prepared: PreparedChallenge,
	sandbox: BrainSandbox,
	source: string,
	opts: EvaluateOptions = {}
): EvaluationResult {
	const t0 = performance.now();
	const { R, challenge } = prepared;
	const { world: wd, creature: cd } = challenge;
	const sim = wd.sim;
	const physicsDt = 1 / sim.physicsHz;
	const brainDt = 1 / sim.brainHz;
	const stepsPerTick = sim.physicsHz / sim.brainHz;
	const totalSteps = Math.round(sim.duration * sim.physicsHz);
	const replayEvery = opts.replayEvery ?? Math.max(1, Math.round(sim.physicsHz / 60));

	const result: EvaluationResult = {
		status: 'ok',
		score: 0,
		duration: sim.duration,
		forwardDisplacement: 0,
		lateralDisplacement: 0,
		averageSpeed: 0,
		maximumSpeed: 0,
		distanceTraveled: 0,
		timeUpright: 0,
		falls: 0,
		maxHeightGain: 0,
		brainCalls: 0,
		invalidOutputs: 0,
		brainCpuTicks: 0,
		simulationTimeMs: 0,
		physicsTimeMs: 0,
		brainTimeMs: 0,
		logs: sandbox.logs
	};

	// ---- brain start-up (compile + init) before any physics exists
	let brainMs = 0;
	const b0 = performance.now();
	try {
		sandbox.start(source, prepared.info, wd.seed);
	} catch (e) {
		const err = e instanceof BrainError ? e : new BrainError('init', String(e));
		result.status = 'brain-error';
		result.error = { kind: err.kind, message: err.message, t: null };
		result.score = 0;
		result.brainTimeMs = performance.now() - b0;
		result.simulationTimeMs = performance.now() - t0;
		return result;
	}
	brainMs += performance.now() - b0;

	const built: BuiltWorld = buildWorld(R, challenge);
	const { world, bodies, colliders, hinges, masses, totalMass, forward, right } = built;
	const nAct = hinges.length;
	const commands = new Float64Array(nAct);
	const targets = new Float64Array(nAct);
	const servo = new Float64Array(nAct);
	const sensors = cd.sensors;
	const contactBodies = sensors.c;
	const creatureHandles = built.creatureColliderHandles;

	// Neutral command (0) maps to the middle of the joint range.
	for (let i = 0; i < nAct; i++) {
		const h = hinges[i];
		targets[i] = (h.min + h.max) / 2;
		servo[i] = 0;
	}

	const com = (): Vec3 => {
		let x = 0;
		let y = 0;
		let z = 0;
		for (let i = 0; i < bodies.length; i++) {
			const p = bodies[i].translation();
			x += p.x * masses[i];
			y += p.y * masses[i];
			z += p.z * masses[i];
		}
		return [x / totalMass, y / totalMass, z / totalMass];
	};

	const com0 = com();
	const progressOf = (c: Vec3) =>
		(c[0] - com0[0]) * forward[0] + (c[1] - com0[1]) * forward[1] + (c[2] - com0[2]) * forward[2];

	const angles = new Float64Array(nAct);
	const rates = new Float64Array(nAct);
	const contacts = new Float64Array(contactBodies.length);

	const readJoints = () => {
		for (let i = 0; i < nAct; i++) {
			const h = hinges[i];
			const qp = q(h.parent.rotation());
			const qc = q(h.child.rotation());
			const fp = qmul(qp, h.frame1);
			const rel = qmul(qconj(fp), qmul(qc, h.frame2));
			// Twist around the joint frame's X axis.
			let x = rel[0];
			let w = rel[3];
			if (w < 0) {
				x = -x;
				w = -w;
			}
			angles[i] = 2 * datan2(x, w);
			const axis = qrot(fp, [1, 0, 0]);
			const wp = h.parent.angvel();
			const wc = h.child.angvel();
			rates[i] = (wc.x - wp.x) * axis[0] + (wc.y - wp.y) * axis[1] + (wc.z - wp.z) * axis[2];
		}
	};

	const readContacts = () => {
		for (let k = 0; k < contactBodies.length; k++) {
			const col = colliders[contactBodies[k]];
			let touching = 0;
			world.contactPairsWith(col, (other) => {
				if (touching || creatureHandles.has(other.handle)) return;
				world.contactPair(col, other, (m) => {
					for (let i = 0; i < m.numContacts(); i++) {
						if (m.contactDist(i) < CONTACT_DISTANCE) {
							touching = 1;
							return;
						}
					}
				});
			});
			contacts[k] = touching;
		}
	};

	// Mean contact force per body since the previous brain tick, in newtons.
	const loadBodies = sensors.load;
	let loads: number[] = loadBodies.map(() => 0);
	const loadSums = new Float64Array(loadBodies.length);
	const accumulateLoads = () => {
		for (let k = 0; k < loadBodies.length; k++) {
			const col = colliders[loadBodies[k]];
			world.contactPairsWith(col, (other) => {
				if (creatureHandles.has(other.handle)) return;
				world.contactPair(col, other, (m) => {
					for (let i = 0; i < m.numContacts(); i++) loadSums[k] += m.contactImpulse(i);
				});
			});
		}
	};
	const readLoads = () => {
		loads = Array.from(loadSums, (impulse) => impulse / brainDt);
		loadSums.fill(0);
	};

	// Mean acceleration of the root body since the previous brain tick (gravity not included).
	let lastVelocity: Vec3 = [0, 0, 0];
	let acceleration: Vec3 = [0, 0, 0];
	const readAcceleration = () => {
		const now = v(bodies[0].linvel());
		const change: Vec3 = [
			(now[0] - lastVelocity[0]) / brainDt,
			(now[1] - lastVelocity[1]) / brainDt,
			(now[2] - lastVelocity[2]) / brainDt
		];
		lastVelocity = now;
		acceleration = qrotInv(q(bodies[0].rotation()), change);
	};

	const rays = sensors.r.map((r) => ({ ...r, dirN: vnorm(r.dir) }));
	const rayValues = new Float64Array(rays.length);
	const readRays = () => {
		for (let k = 0; k < rays.length; k++) {
			const r = rays[k];
			const body = bodies[r.body];
			const qb = q(body.rotation());
			const p = v(body.translation());
			const o = qrot(qb, r.from);
			const d = qrot(qb, r.dirN);
			const ray = new R.Ray(
				{ x: p[0] + o[0], y: p[1] + o[1], z: p[2] + o[2] },
				{ x: d[0], y: d[1], z: d[2] }
			);
			const hit = world.castRay(ray, r.range, true, undefined, GROUP_RAY);
			rayValues[k] = hit ? hit.timeOfImpact : r.range;
		}
	};

	const buildState = (t: number): string => {
		let s = `{"t":${num(t)},"dt":${num(brainDt)}`;
		if (nAct > 0 && (sensors.a || sensors.v)) readJoints();
		if (sensors.a) s += `,"a":${arr(angles)}`;
		if (sensors.v) s += `,"v":${arr(rates)}`;
		if (contactBodies.length) {
			readContacts();
			s += `,"c":${arr(contacts)}`;
		}
		if (sensors.g || sensors.w || sensors.d) {
			const root = bodies[0];
			const q0 = q(root.rotation());
			if (sensors.g) s += `,"g":${arr(qrotInv(q0, [0, -1, 0]))}`;
			if (sensors.w) s += `,"w":${arr(qrotInv(q0, v(root.angvel())))}`;
			if (sensors.d) s += `,"d":${arr(qrotInv(q0, forward))}`;
		}
		if (rays.length) {
			readRays();
			s += `,"r":${arr(rayValues)}`;
		}
		if (sensors.acc) s += `,"acc":${arr(acceleration)}`;
		if (loadBodies.length) s += `,"load":${arr(loads)}`;
		return s + '}';
	};

	// ---- recording buffers
	let replay: Replay | undefined;
	let frame = 0;
	const recordFrame = () => {
		if (!replay) return;
		const base = frame * bodies.length * 7;
		for (let i = 0; i < bodies.length; i++) {
			const p = bodies[i].translation();
			const r = bodies[i].rotation();
			const o = base + i * 7;
			replay.data[o] = p.x;
			replay.data[o + 1] = p.y;
			replay.data[o + 2] = p.z;
			replay.data[o + 3] = r.x;
			replay.data[o + 4] = r.y;
			replay.data[o + 5] = r.z;
			replay.data[o + 6] = r.w;
		}
		replay.progress[frame] = progressOf(com());
		frame++;
	};
	if (opts.replay) {
		const frames = Math.floor(totalSteps / replayEvery) + 1;
		replay = {
			dt: replayEvery * physicsDt,
			frames,
			bodies: bodies.length,
			data: new Float32Array(frames * bodies.length * 7),
			progress: new Float32Array(frames)
		};
		recordFrame();
	}

	const telemetry: Telemetry | undefined = opts.telemetry
		? { t: [], com: [], progress: [], upright: [], commands: [], angles: [], contacts: [] }
		: undefined;

	// ---- metrics accumulators
	const window = Math.max(1, Math.round(0.5 * sim.brainHz));
	const history: Vec3[] = [];
	let upright = 0;
	let samples = 0;
	let isUp = true;
	let falls = 0;
	let path = 0;
	let maxSpeed = 0;
	let maxHeight = 0;
	let prev = com0;
	let faulted = false;

	const sample = (t: number) => {
		const c = com();
		const up = qrot(q(bodies[0].rotation()), [0, 1, 0])[1];
		samples++;
		if (up > UPRIGHT_THRESHOLD) upright++;
		if (isUp && up < FALL_THRESHOLD) {
			isUp = false;
			falls++;
		} else if (!isUp && up > RECOVER_THRESHOLD) isUp = true;
		const dx = c[0] - prev[0];
		const dz = c[2] - prev[2];
		path += Math.sqrt(dx * dx + dz * dz);
		prev = c;
		history.push(c);
		if (history.length > window) {
			const old = history[history.length - 1 - window];
			const wx = c[0] - old[0];
			const wz = c[2] - old[2];
			maxSpeed = Math.max(maxSpeed, Math.sqrt(wx * wx + wz * wz) / (window * brainDt));
		}
		maxHeight = Math.max(maxHeight, c[1] - com0[1]);
		if (telemetry) {
			telemetry.t.push(t);
			telemetry.com.push(c);
			telemetry.progress.push(progressOf(c));
			telemetry.upright.push(up);
			telemetry.commands.push(Array.from(commands));
			if (!(sensors.a || sensors.v)) readJoints();
			telemetry.angles.push(Array.from(angles));
			if (!contactBodies.length) telemetry.contacts.push([]);
			else telemetry.contacts.push(Array.from(contacts));
			if (sensors.acc) (telemetry.acc ??= []).push(acceleration);
			if (loadBodies.length) (telemetry.loads ??= []).push(loads);
		}
	};

	// ---- main loop
	let physicsMs = 0;
	for (let step = 0; step < totalSteps; step++) {
		if (step % stepsPerTick === 0) {
			const t = step * physicsDt;
			const bs = performance.now();
			if (sensors.acc) readAcceleration();
			if (loadBodies.length) readLoads();
			if (!faulted) {
				sandbox.logTime = t;
				try {
					sandbox.think(buildState(t), commands);
					result.brainCalls++;
				} catch (e) {
					const err = e instanceof BrainError ? e : new BrainError('runtime', String(e));
					faulted = true;
					commands.fill(0);
					result.status = 'brain-fault';
					result.error = { kind: err.kind, message: err.message, t };
				}
			} else if (contactBodies.length || sensors.a || sensors.v) {
				// Keep sensors fresh for telemetry even after a fault.
				if (sensors.a || sensors.v) readJoints();
				if (contactBodies.length) readContacts();
			}
			brainMs += performance.now() - bs;
			for (let i = 0; i < nAct; i++) {
				const h = hinges[i];
				targets[i] = h.min + ((commands[i] + 1) / 2) * (h.max - h.min);
			}
			sample(t);
		}
		// Servo targets slew toward the commanded angle at the joint's speed limit.
		for (let i = 0; i < nAct; i++) {
			const h = hinges[i];
			const maxStep = h.def.speed * physicsDt;
			const d = targets[i] - servo[i];
			if (d === 0) continue;
			servo[i] += d > maxStep ? maxStep : d < -maxStep ? -maxStep : d;
			(
				h.joint as unknown as { configureMotorPosition(t: number, k: number, d: number): void }
			).configureMotorPosition(servo[i], h.def.stiffness, h.def.damping);
		}
		const ps = performance.now();
		world.step();
		if (loadBodies.length) accumulateLoads();
		physicsMs += performance.now() - ps;
		if (replay && (step + 1) % replayEvery === 0) recordFrame();
	}

	const c1 = com();
	const delta: Vec3 = [c1[0] - com0[0], c1[1] - com0[1], c1[2] - com0[2]];
	const fwd = delta[0] * forward[0] + delta[1] * forward[1] + delta[2] * forward[2];
	const lat = delta[0] * right[0] + delta[2] * right[2];
	const dx = c1[0] - prev[0];
	const dz = c1[2] - prev[2];
	path += Math.sqrt(dx * dx + dz * dz);

	result.score = fwd;
	result.forwardDisplacement = fwd;
	result.lateralDisplacement = lat;
	result.averageSpeed = fwd / sim.duration;
	result.maximumSpeed = maxSpeed;
	result.distanceTraveled = path;
	result.timeUpright = samples ? upright / samples : 0;
	result.falls = falls;
	result.maxHeightGain = maxHeight;
	result.invalidOutputs = sandbox.stats.invalidOutputs;
	result.brainCpuTicks = sandbox.stats.cpuTicks;
	result.physicsTimeMs = physicsMs;
	result.brainTimeMs = brainMs;
	if (telemetry) result.telemetry = telemetry;
	if (replay) result.replay = replay;
	world.free();
	result.simulationTimeMs = performance.now() - t0;
	return result;
}
