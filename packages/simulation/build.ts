/**
 * Builds a Rapier world from validated definitions. Body, collider and joint
 * creation order is fixed (static boxes in expansion order, then creature
 * bodies in definition order, then joints in definition order), which is
 * required for deterministic results.
 */

import type {
	Collider,
	ImpulseJoint,
	RigidBody,
	World
} from '@dimforge/rapier3d-deterministic-compat';
import {
	ValidationError,
	buildStaticBoxes,
	forwardUnit,
	type BodyDef,
	type Challenge,
	type HingeJointDef
} from '../challenges/index.ts';
import {
	DEG,
	qconj,
	qeulerDeg,
	qfromTo,
	qmul,
	qrot,
	qrotInv,
	vadd,
	vnorm,
	vsub,
	type Quat,
	type Vec3
} from '../shared/math.ts';
import type { Rapier } from './rapier.ts';

/** Gap between the creature's lowest point and the spawn surface (metres). */
export const SPAWN_CLEARANCE = 0.01;
/** Overlap tolerated between non-jointed creature parts at spawn (metres). */
export const SPAWN_OVERLAP_TOLERANCE = 0.002;

// Collision groups: upper 16 bits membership, lower 16 bits filter.
export const GROUP_WORLD = (0x0001 << 16) | 0xffff;
export const GROUP_CREATURE = (0x0002 << 16) | 0xffff;
export const GROUP_RAY = (0xffff << 16) | 0x0001;

export interface HingeInfo {
	index: number;
	def: HingeJointDef;
	joint: ImpulseJoint;
	parent: RigidBody;
	child: RigidBody;
	/** Joint frame rotation in each body's local frame (X = hinge axis). */
	frame1: Quat;
	frame2: Quat;
	min: number;
	max: number;
}

export interface BuiltWorld {
	world: World;
	bodies: RigidBody[];
	colliders: Collider[];
	creatureColliderHandles: Set<number>;
	hinges: HingeInfo[];
	masses: number[];
	totalMass: number;
	forward: Vec3;
	right: Vec3;
	/** Initial world poses of the creature bodies. */
	spawn: { pos: Vec3; rot: Quat }[];
}

/** Lowest point of a body in the creature frame. */
function bodyMinY(b: BodyDef): number {
	const q = qeulerDeg(b.rot);
	if (b.shape === 'sphere') return b.pos[1] - b.size[0];
	if (b.shape === 'capsule') {
		const tip = qrot(q, [0, b.size[1] / 2, 0]);
		return b.pos[1] - Math.abs(tip[1]) - b.size[0];
	}
	const he: Vec3 = [b.size[0] / 2, b.size[1] / 2, b.size[2] / 2];
	const ex = qrot(q, [he[0], 0, 0]);
	const ey = qrot(q, [0, he[1], 0]);
	const ez = qrot(q, [0, 0, he[2]]);
	return b.pos[1] - (Math.abs(ex[1]) + Math.abs(ey[1]) + Math.abs(ez[1]));
}

/**
 * Initial world poses of all creature bodies: yaw around +Y at the start
 * point, lifted so the lowest point is SPAWN_CLEARANCE above the surface.
 * Pure function (no physics engine needed), also used by the renderer.
 */
export function spawnPoses(challenge: Challenge) {
	const { world: wd, creature: cd } = challenge;
	const [sx, sy, sz, yaw] = wd.start;
	const qy = qeulerDeg([0, yaw, 0]);
	let minY = Infinity;
	for (const b of cd.bodies) minY = Math.min(minY, bodyMinY(b));
	const lift = sy + SPAWN_CLEARANCE - minY;
	const place = (p: Vec3): Vec3 => vadd(qrot(qy, p), [sx, lift, sz]);
	const poses = cd.bodies.map((b) => ({ pos: place(b.pos), rot: qmul(qy, qeulerDeg(b.rot)) }));
	return { place, qy, poses };
}

export function buildWorld(R: Rapier, challenge: Challenge): BuiltWorld {
	const { world: wd, creature: cd } = challenge;
	const world = new R.World({ x: 0, y: -wd.gravity, z: 0 });
	world.timestep = 1 / wd.sim.physicsHz;
	world.integrationParameters.numSolverIterations = wd.sim.solverIterations;
	world.integrationParameters.numInternalPgsIterations = wd.sim.pgsIterations;

	try {
		// Static environment.
		for (const box of buildStaticBoxes(wd)) {
			const desc = R.ColliderDesc.cuboid(box.half[0], box.half[1], box.half[2])
				.setTranslation(box.pos[0], box.pos[1], box.pos[2])
				.setRotation({ x: box.rot[0], y: box.rot[1], z: box.rot[2], w: box.rot[3] })
				.setFriction(box.friction)
				.setRestitution(box.restitution)
				.setCollisionGroups(GROUP_WORLD);
			world.createCollider(desc);
		}

		const { place, qy, poses } = spawnPoses(challenge);
		const bodies: RigidBody[] = [];
		const colliders: Collider[] = [];
		const masses: number[] = [];
		const spawn: { pos: Vec3; rot: Quat }[] = [];
		const handles = new Set<number>();
		for (let bi = 0; bi < cd.bodies.length; bi++) {
			const b = cd.bodies[bi];
			const { pos, rot } = poses[bi];
			const body = world.createRigidBody(
				R.RigidBodyDesc.dynamic()
					.setTranslation(pos[0], pos[1], pos[2])
					.setRotation({ x: rot[0], y: rot[1], z: rot[2], w: rot[3] })
					.setCanSleep(false)
			);
			let desc;
			if (b.shape === 'box')
				desc = R.ColliderDesc.cuboid(b.size[0] / 2, b.size[1] / 2, b.size[2] / 2);
			else if (b.shape === 'sphere') desc = R.ColliderDesc.ball(b.size[0]);
			else desc = R.ColliderDesc.capsule(b.size[1] / 2, b.size[0]);
			desc
				.setMass(b.mass)
				.setFriction(b.friction)
				.setRestitution(b.restitution)
				.setCollisionGroups(GROUP_CREATURE);
			const col = world.createCollider(desc, body);
			bodies.push(body);
			colliders.push(col);
			masses.push(b.mass);
			spawn.push({ pos, rot });
			handles.add(col.handle);
		}

		// Joints.
		const hinges: HingeInfo[] = [];
		const jointed = new Set<string>();
		cd.joints.forEach((j) => {
			const p = bodies[j.parent];
			const c = bodies[j.child];
			const qp = spawn[j.parent].rot;
			const qc = spawn[j.child].rot;
			const anchor = place(j.at);
			const a1 = qrotInv(qp, vsub(anchor, spawn[j.parent].pos));
			const a2 = qrotInv(qc, vsub(anchor, spawn[j.child].pos));
			const v1 = { x: a1[0], y: a1[1], z: a1[2] };
			const v2 = { x: a2[0], y: a2[1], z: a2[2] };
			jointed.add(`${Math.min(j.parent, j.child)}:${Math.max(j.parent, j.child)}`);
			if (j.type === 'fixed') {
				const f1 = qconj(qp);
				const f2 = qconj(qc);
				const jd = R.JointData.fixed(v1, { x: f1[0], y: f1[1], z: f1[2], w: f1[3] }, v2, {
					x: f2[0],
					y: f2[1],
					z: f2[2],
					w: f2[3]
				});
				const joint = world.createImpulseJoint(jd, p, c, true);
				joint.setContactsEnabled(false);
				return;
			}
			const axisWorld = vnorm(qrot(qy, j.axis));
			const frame = qfromTo([1, 0, 0], axisWorld);
			const frame1 = qmul(qconj(qp), frame);
			const frame2 = qmul(qconj(qc), frame);
			const ax = qrotInv(qp, axisWorld);
			const jd = R.JointData.revolute(v1, v2, { x: ax[0], y: ax[1], z: ax[2] });
			const min = j.min * DEG;
			const max = j.max * DEG;
			const joint = world.createImpulseJoint(jd, p, c, true) as ImpulseJoint & {
				configureMotorModel(m: number): void;
				setLimits(min: number, max: number): void;
				setMotorMaxForce(f: number): void;
				configureMotorPosition(t: number, k: number, d: number): void;
			};
			joint.setLocalFrame1(v1, { x: frame1[0], y: frame1[1], z: frame1[2], w: frame1[3] });
			joint.setLocalFrame2(v2, { x: frame2[0], y: frame2[1], z: frame2[2], w: frame2[3] });
			joint.setContactsEnabled(false);
			// Limits must be applied on the live joint (JointData.limits is ignored for revolute joints).
			joint.setLimits(min, max);
			joint.configureMotorModel(R.MotorModel.ForceBased);
			joint.setMotorMaxForce(j.torque);
			joint.configureMotorPosition(0, j.stiffness, j.damping);
			hinges.push({
				index: hinges.length,
				def: j,
				joint,
				parent: p,
				child: c,
				frame1,
				frame2,
				min,
				max
			});
		});

		// Reject initial intersections between non-jointed creature parts and with the world.
		for (let i = 0; i < colliders.length; i++) {
			for (let k = i + 1; k < colliders.length; k++) {
				if (jointed.has(`${i}:${k}`)) continue;
				const hit = colliders[i].contactCollider(colliders[k], 0);
				if (hit && hit.distance < -SPAWN_OVERLAP_TOLERANCE) {
					throw new ValidationError(
						'creature.bodies',
						`bodies "${cd.bodies[i].name}" and "${cd.bodies[k].name}" overlap by ${(-hit.distance).toFixed(3)} m at spawn but are not directly jointed`
					);
				}
			}
		}
		world.forEachCollider((other) => {
			if (handles.has(other.handle)) return;
			for (let i = 0; i < colliders.length; i++) {
				const hit = colliders[i].contactCollider(other, 0);
				if (hit && hit.distance < -SPAWN_OVERLAP_TOLERANCE) {
					throw new ValidationError(
						'world.start',
						`creature body "${cd.bodies[i].name}" spawns inside the environment; move the start point`
					);
				}
			}
		});

		const forward = forwardUnit(wd);
		const right: Vec3 = [-forward[2], 0, forward[0]];
		return {
			world,
			bodies,
			colliders,
			creatureColliderHandles: handles,
			hinges,
			masses,
			totalMass: masses.reduce((a, b) => a + b, 0),
			forward,
			right,
			spawn
		};
	} catch (e) {
		world.free();
		throw e;
	}
}
