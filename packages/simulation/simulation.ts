/**
 * One creature on one course, moved forward a brain tick at a time. Scoring a
 * brain (engine.ts) and search scripts that steer the creature themselves both
 * run on this class, so they always agree to the last bit.
 */

import type { Collider } from '@dimforge/rapier3d-deterministic-compat';
import type { Challenge } from '../challenges/index.ts';
import { datan2, qconj, qmul, qrot, qrotInv, vnorm, type Quat, type Vec3 } from '../shared/math.ts';
import { GROUP_RAY, buildWorld, type BuiltWorld } from './build.ts';
import { loadRapier, type Rapier } from './rapier.ts';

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

/** A moment to go back to. It stays valid, and can be restored any number of times. */
export interface SavedMoment {
	readonly physics: Uint8Array;
	readonly tick: number;
	readonly servo: Float64Array;
	readonly loads: number[];
	readonly loadSums: Float64Array;
	readonly lastVelocity: Vec3;
	readonly acceleration: Vec3;
}

export class Simulation {
	/** Brain ticks in a complete run. */
	readonly ticks: number;
	/** Brain ticks done so far. */
	tick = 0;
	readonly built: BuiltWorld;
	readonly initialCom: Vec3;
	readonly angles: Float64Array;
	readonly rates: Float64Array;
	readonly contacts: Float64Array;
	/** Mean contact force per body with a load sensor since the previous brain tick, in newtons. */
	loads: number[];
	/** Mean acceleration of the root body since the previous brain tick (gravity not included). */
	acceleration: Vec3 = [0, 0, 0];

	private readonly R: Rapier;
	private readonly challenge: Challenge;
	private readonly brainDt: number;
	private readonly physicsDt: number;
	private readonly stepsPerTick: number;
	private readonly targets: Float64Array;
	private readonly servo: Float64Array;
	private readonly loadSums: Float64Array;
	private readonly rays: { body: number; from: Vec3; range: number; dirN: Vec3 }[];
	private readonly rayValues: Float64Array;
	private lastVelocity: Vec3 = [0, 0, 0];

	constructor(R: Rapier, challenge: Challenge) {
		this.R = R;
		this.challenge = challenge;
		const { sim } = challenge.world;
		const { sensors } = challenge.creature;
		this.physicsDt = 1 / sim.physicsHz;
		this.brainDt = 1 / sim.brainHz;
		this.stepsPerTick = sim.physicsHz / sim.brainHz;
		this.ticks = Math.ceil(Math.round(sim.duration * sim.physicsHz) / this.stepsPerTick);
		this.built = buildWorld(R, challenge);
		const n = this.built.hinges.length;
		this.targets = new Float64Array(n);
		this.servo = new Float64Array(n);
		this.angles = new Float64Array(n);
		this.rates = new Float64Array(n);
		this.contacts = new Float64Array(sensors.c.length);
		this.loads = sensors.load.map(() => 0);
		this.loadSums = new Float64Array(sensors.load.length);
		this.rays = sensors.r.map((r) => ({ ...r, dirN: vnorm(r.dir) }));
		this.rayValues = new Float64Array(this.rays.length);
		this.initialCom = this.com();
	}

	// ---------------------------------------------------- for search scripts

	/** Number of commands that `step` expects, in the order of the actuators. */
	get actuators(): number {
		return this.servo.length;
	}

	/** Simulated seconds so far. */
	get t(): number {
		return this.tick * this.stepsPerTick * this.physicsDt;
	}

	get done(): boolean {
		return this.tick >= this.ticks;
	}

	/** Forward displacement so far in metres; the score once the run is done. */
	get progress(): number {
		return this.progressOf(this.com());
	}

	/** Current forward speed of the centre of mass in m/s. */
	get speed(): number {
		const { bodies, masses, totalMass, forward } = this.built;
		let sum = 0;
		bodies.forEach((b, i) => {
			const l = b.linvel();
			sum += (l.x * forward[0] + l.y * forward[1] + l.z * forward[2]) * masses[i];
		});
		return sum / totalMass;
	}

	/** 1 = the root body is upright, 0 = on its side, -1 = upside down. */
	get upright(): number {
		return qrot(q(this.built.bodies[0].rotation()), [0, 1, 0])[1];
	}

	/** Holds the commands for a number of brain ticks, or until the run is done. */
	step(commands: ArrayLike<number>, ticks = 1): void {
		const safe = Float64Array.from({ length: this.actuators }, (_, i) => {
			const x = commands[i];
			return Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0;
		});
		for (let k = 0; k < ticks && !this.done; k++) {
			this.command(safe);
			for (let i = this.physicsStepsInTick(); i > 0; i--) this.physicsStep();
			this.tick++;
			this.readIntervalSensors();
		}
	}

	/** What a brain's `think` would receive right now. */
	sense(): Record<string, number | number[]> {
		return JSON.parse(this.senseJson(this.t)) as Record<string, number | number[]>;
	}

	save(): SavedMoment {
		return {
			physics: this.built.world.takeSnapshot(),
			tick: this.tick,
			servo: this.servo.slice(),
			loads: [...this.loads],
			loadSums: this.loadSums.slice(),
			lastVelocity: this.lastVelocity,
			acceleration: this.acceleration
		};
	}

	restore(saved: SavedMoment): void {
		const { built } = this;
		const world = this.R.World.restoreSnapshot(saved.physics);
		const colliderHandles = built.colliders.map((c) => c.handle);
		const bodyHandles = built.bodies.map((b) => b.handle);
		const jointHandles = built.hinges.map((h) => h.joint.handle);
		const joints = this.challenge.creature.joints.filter((j) => j.type === 'hinge');
		built.world.free();
		built.world = world;
		built.colliders = colliderHandles.map((h) => world.getCollider(h));
		built.bodies = bodyHandles.map((h) => world.getRigidBody(h));
		built.hinges.forEach((h, i) => {
			h.joint = world.getImpulseJoint(jointHandles[i]);
			h.parent = built.bodies[joints[i].parent];
			h.child = built.bodies[joints[i].child];
		});
		this.tick = saved.tick;
		this.servo.set(saved.servo);
		this.loads = [...saved.loads];
		this.loadSums.set(saved.loadSums);
		this.lastVelocity = saved.lastVelocity;
		this.acceleration = saved.acceleration;
	}

	/** Frees the physics world. */
	dispose(): void {
		this.built.world.free();
	}

	// ------------------------------------------------- building blocks of a run

	com(): Vec3 {
		const { bodies, masses, totalMass } = this.built;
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
	}

	progressOf(c: Vec3): number {
		const { forward } = this.built;
		const from = this.initialCom;
		return (
			(c[0] - from[0]) * forward[0] + (c[1] - from[1]) * forward[1] + (c[2] - from[2]) * forward[2]
		);
	}

	/** The last tick is shorter if the duration is not a whole number of ticks. */
	private physicsStepsInTick(): number {
		const { sim } = this.challenge.world;
		const total = Math.round(sim.duration * sim.physicsHz);
		return Math.min(this.stepsPerTick, total - this.tick * this.stepsPerTick);
	}

	/** Commands in [-1, 1] become target angles within the joint limits. */
	command(commands: Float64Array): void {
		const { hinges } = this.built;
		for (let i = 0; i < hinges.length; i++) {
			const h = hinges[i];
			this.targets[i] = h.min + ((commands[i] + 1) / 2) * (h.max - h.min);
		}
	}

	physicsStep(): void {
		const { hinges, world } = this.built;
		// Servo targets slew toward the commanded angle at the joint's speed limit.
		for (let i = 0; i < hinges.length; i++) {
			const h = hinges[i];
			const maxStep = h.def.speed * this.physicsDt;
			const d = this.targets[i] - this.servo[i];
			if (d === 0) continue;
			this.servo[i] += d > maxStep ? maxStep : d < -maxStep ? -maxStep : d;
			(
				h.joint as unknown as { configureMotorPosition(t: number, k: number, d: number): void }
			).configureMotorPosition(this.servo[i], h.def.stiffness, h.def.damping);
		}
		world.step();
		if (this.loads.length) this.accumulateLoads();
	}

	/** Sensors that measure over the time since the previous brain tick; read once per tick. */
	readIntervalSensors(): void {
		const { acc, load } = this.challenge.creature.sensors;
		if (acc) this.readAcceleration();
		if (load.length) this.readLoads();
	}

	readJoints(): void {
		const { hinges } = this.built;
		for (let i = 0; i < hinges.length; i++) {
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
			this.angles[i] = 2 * datan2(x, w);
			const axis = qrot(fp, [1, 0, 0]);
			const wp = h.parent.angvel();
			const wc = h.child.angvel();
			this.rates[i] = (wc.x - wp.x) * axis[0] + (wc.y - wp.y) * axis[1] + (wc.z - wp.z) * axis[2];
		}
	}

	readContacts(): void {
		const { world, colliders, creatureColliderHandles } = this.built;
		const { c } = this.challenge.creature.sensors;
		for (let k = 0; k < c.length; k++) {
			const col = colliders[c[k]];
			let touching = 0;
			world.contactPairsWith(col, (other: Collider) => {
				if (touching || creatureColliderHandles.has(other.handle)) return;
				world.contactPair(col, other, (m) => {
					for (let i = 0; i < m.numContacts(); i++) {
						if (m.contactDist(i) < CONTACT_DISTANCE) {
							touching = 1;
							return;
						}
					}
				});
			});
			this.contacts[k] = touching;
		}
	}

	private accumulateLoads(): void {
		const { world, colliders, creatureColliderHandles } = this.built;
		const { load } = this.challenge.creature.sensors;
		for (let k = 0; k < load.length; k++) {
			const col = colliders[load[k]];
			world.contactPairsWith(col, (other: Collider) => {
				if (creatureColliderHandles.has(other.handle)) return;
				world.contactPair(col, other, (m) => {
					for (let i = 0; i < m.numContacts(); i++) this.loadSums[k] += m.contactImpulse(i);
				});
			});
		}
	}

	private readLoads(): void {
		this.loads = Array.from(this.loadSums, (impulse) => impulse / this.brainDt);
		this.loadSums.fill(0);
	}

	private readAcceleration(): void {
		const root = this.built.bodies[0];
		const now = v(root.linvel());
		const change: Vec3 = [
			(now[0] - this.lastVelocity[0]) / this.brainDt,
			(now[1] - this.lastVelocity[1]) / this.brainDt,
			(now[2] - this.lastVelocity[2]) / this.brainDt
		];
		this.lastVelocity = now;
		this.acceleration = qrotInv(q(root.rotation()), change);
	}

	private readRays(): void {
		const { world, bodies } = this.built;
		for (let k = 0; k < this.rays.length; k++) {
			const r = this.rays[k];
			const body = bodies[r.body];
			const qb = q(body.rotation());
			const p = v(body.translation());
			const o = qrot(qb, r.from);
			const d = qrot(qb, r.dirN);
			const ray = new this.R.Ray(
				{ x: p[0] + o[0], y: p[1] + o[1], z: p[2] + o[2] },
				{ x: d[0], y: d[1], z: d[2] }
			);
			const hit = world.castRay(ray, r.range, true, undefined, GROUP_RAY);
			this.rayValues[k] = hit ? hit.timeOfImpact : r.range;
		}
	}

	/** The state for `think` as JSON. */
	senseJson(t: number): string {
		const { sensors } = this.challenge.creature;
		const { bodies, forward } = this.built;
		let s = `{"t":${num(t)},"dt":${num(this.brainDt)}`;
		if (this.actuators > 0 && (sensors.a || sensors.v)) this.readJoints();
		if (sensors.a) s += `,"a":${arr(this.angles)}`;
		if (sensors.v) s += `,"v":${arr(this.rates)}`;
		if (sensors.c.length) {
			this.readContacts();
			s += `,"c":${arr(this.contacts)}`;
		}
		if (sensors.g || sensors.w || sensors.d) {
			const root = bodies[0];
			const q0 = q(root.rotation());
			if (sensors.g) s += `,"g":${arr(qrotInv(q0, [0, -1, 0]))}`;
			if (sensors.w) s += `,"w":${arr(qrotInv(q0, v(root.angvel())))}`;
			if (sensors.d) s += `,"d":${arr(qrotInv(q0, forward))}`;
		}
		if (this.rays.length) {
			this.readRays();
			s += `,"r":${arr(this.rayValues)}`;
		}
		if (sensors.acc) s += `,"acc":${arr(this.acceleration)}`;
		if (sensors.load.length) s += `,"load":${arr(this.loads)}`;
		return s + '}';
	}
}

/**
 * A simulation that a search script steers itself, without a brain:
 *
 *   const sim = await createSimulation(decodeChallenge(url));
 *   sim.step([1, 0, -1, ...], 3);   // hold these commands for 3 brain ticks
 *   sim.sense();                    // what think() would receive
 *   const moment = sim.save();
 *   sim.step(...); sim.progress; sim.speed; sim.upright; sim.done;
 *   sim.restore(moment);            // try something else from here
 *
 * A brain that returns the same commands gets exactly the same score.
 */
export async function createSimulation(challenge: Challenge): Promise<Simulation> {
	return new Simulation(await loadRapier(), challenge);
}
