/**
 * `creature critter`: check a creature and describe it, for AI assistants that
 * build one. A body can look right and still not work, so it is also tried out
 * in the simulator: standing still, moving every joint, and a few simple gaits.
 */
import {
	bodyHalfExtents,
	bodyLabel,
	jointLabel,
	normalizeWorld,
	pointShapeDistance,
	type CreatureDef
} from '../../packages/challenges/index.ts';
import { speciesName } from '../../packages/identity/index.ts';
import {
	DEG,
	qconj,
	qeulerDeg,
	qmul,
	qrot,
	qrotInv,
	round,
	vadd,
	vsub,
	type Vec3
} from '../../packages/shared/math.ts';
import {
	createEvaluator,
	spawnPoses,
	type EvaluationResult
} from '../../packages/simulation/index.ts';
import type { Pose } from './render.ts';

const STAND_SECONDS = 3;
const GAIT_SECONDS = 5;

export interface JointTest {
	actuator: number;
	/** The bodies it connects. */
	joint: string;
	/** Angles asked for and reached at command -1 and +1, in degrees. */
	range: [number, number];
	reached: [number, number];
	/** How the end of the limb moves from command -1 to +1, seen from the root body. */
	motion: string;
	/** Bodies that move along, and the poses at command -1 and +1. */
	moving: number[];
	poses: [Pose[], Pose[]];
}

export interface CritterTest {
	stand: { poses: Pose[]; uprightDegrees: number; sink: number; drift: number; sag: number[] };
	joints: JointTest[];
	gait: { best: number; tried: number; seconds: number };
}

function posesAt(result: EvaluationResult, seconds: number): Pose[] {
	const { data, frames, bodies, dt } = result.replay!;
	const frame = Math.min(frames - 1, Math.round(seconds / dt));
	return Array.from({ length: bodies }, (_, i) => {
		const o = (frame * bodies + i) * 7;
		return {
			pos: [data[o], data[o + 1], data[o + 2]],
			rot: [data[o + 3], data[o + 4], data[o + 5], data[o + 6]]
		};
	});
}

/** The same pose with the root body back where it started. */
function relativeToRoot(poses: Pose[], root: Pose): Pose[] {
	const turn = qmul(root.rot, qconj(poses[0].rot));
	return poses.map((p) => ({
		pos: vadd(root.pos, qrot(turn, vsub(p.pos, poses[0].pos))),
		rot: qmul(turn, p.rot)
	}));
}

function describeMotion([x, y, z]: Vec3): string {
	const parts = [
		{ d: x, words: ['forward', 'back'] },
		{ d: y, words: ['up', 'down'] },
		{ d: z, words: ['right', 'left'] }
	]
		.filter((p) => Math.abs(p.d) >= 0.01)
		.sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
		.map((p) => `${round(Math.abs(p.d) * 100, 0)} cm ${p.words[p.d > 0 ? 0 : 1]}`);
	return parts.join(', ') || 'turns in place';
}

/** Runs the creature on flat ground, and floating for the joints. */
export async function testCritter(original: CreatureDef): Promise<CritterTest> {
	// Joint angles are only recorded with their sensor on.
	const creature = { ...original, sensors: { ...original.sensors, a: true } };
	const hinges = creature.joints.filter((j) => j.type === 'hinge');
	const n = hinges.length;
	const run = async (world: unknown, brains: string[]) => {
		const evaluator = await createEvaluator({ world: normalizeWorld(world), creature });
		try {
			const results: EvaluationResult[] = [];
			for (const brain of brains)
				results.push(await evaluator.evaluate(brain, { telemetry: true, replay: true }));
			return results;
		} finally {
			evaluator.dispose();
		}
	};
	const zeros = `function think() { return ${JSON.stringify(hinges.map(() => 0))}; }`;

	const [standing] = await run({ sim: { duration: STAND_SECONDS } }, [zeros]);
	const { com, angles, upright } = standing.telemetry!;
	const last = com.length - 1;
	const settled = angles[last] ?? [];
	const stand = {
		poses: posesAt(standing, STAND_SECONDS),
		uprightDegrees: round(Math.acos(Math.max(-1, Math.min(1, upright[last]))) / DEG, 0),
		sink: round(com[0][1] - com[last][1], 3),
		drift: round(Math.hypot(com[last][0] - com[0][0], com[last][2] - com[0][2]), 3),
		sag: hinges.map((j, i) => round(Math.abs(settled[i] / DEG - (j.min + j.max) / 2), 1))
	};

	// Weightless and far from the ground, only the creature's own body can block a joint.
	const slowest = Math.max(0, ...hinges.map((j) => ((j.max - j.min) * DEG) / j.speed));
	const half = Math.min(10, Math.ceil(slowest + 1.5));
	const floating = { gravity: 0, start: [0, 5, 0, 0], sim: { duration: half * 2 } };
	const root = spawnPoses({ world: normalizeWorld({}), creature }).poses[0];
	const swings = await run(
		floating,
		hinges.map(
			(_, i) =>
				`function think(s) { var o = ${JSON.stringify(hinges.map(() => 0))}; o[${i}] = s.t < ${half} ? -1 : 1; return o; }`
		)
	);
	const joints = swings.map((r, i): JointTest => {
		const j = hinges[i];
		const moving = [j.child];
		for (let grew = true; grew;) {
			grew = false;
			for (const k of creature.joints)
				if (moving.includes(k.parent) && !moving.includes(k.child)) {
					moving.push(k.child);
					grew = true;
				}
		}
		const t = r.telemetry!;
		const before = t.t.filter((x) => x < half - 1e-6).length - 1;
		const poses: [Pose[], Pose[]] = [
			relativeToRoot(posesAt(r, half - 0.05), root),
			relativeToRoot(posesAt(r, half * 2), root)
		];
		// Follow the point of the limb that is farthest from the joint.
		let tip = { body: j.child, local: [0, 0, 0] as Vec3, distance: -1 };
		for (const body of moving) {
			const b = creature.bodies[body];
			const e = bodyHalfExtents(b);
			for (let axis = 0; axis < 3; axis++)
				for (const sign of [-1, 1]) {
					const local: Vec3 = [0, 0, 0];
					local[axis] = sign * e[axis];
					const d = vsub(vadd(b.pos, qrot(qeulerDeg(b.rot), local)), j.at);
					const distance = Math.hypot(...d);
					if (distance > tip.distance) tip = { body, local, distance };
				}
		}
		const [from, to] = poses.map((p) => vadd(p[tip.body].pos, qrot(p[tip.body].rot, tip.local)));
		return {
			actuator: i,
			joint: jointLabel(j),
			range: [j.min, j.max],
			reached: [round(t.angles[before][i] / DEG, 0), round(t.angles.at(-1)![i] / DEG, 0)],
			motion: describeMotion(qrotInv(root.rot, vsub(to, from))),
			moving,
			poses
		};
	});

	// Neighbouring joints at different phases: crude, but most working bodies get somewhere.
	const gaits = n
		? [3, 6, 10].flatMap((speed) =>
				[0.5, 1.6, 2.5, 3.14].map(
					(shift) =>
						`function think(s) { var o = []; for (var i = 0; i < ${n}; i++) o.push(0.7 * Math.sin(s.t * ${speed} + i * ${shift})); return o; }`
				)
			)
		: [];
	const walks = await run({ sim: { duration: GAIT_SECONDS } }, gaits);
	const best = Math.max(0, ...walks.map((w) => Math.abs(w.score)));
	return {
		stand,
		joints,
		gait: { best: round(best, 2), tried: gaits.length, seconds: GAIT_SECONDS }
	};
}

function measure(creature: CreatureDef) {
	const min: Vec3 = [Infinity, Infinity, Infinity];
	const max: Vec3 = [-Infinity, -Infinity, -Infinity];
	for (const b of creature.bodies) {
		const q = qeulerDeg(b.rot);
		const e = bodyHalfExtents(b);
		for (let i = 0; i < 3; i++) {
			let reach: number;
			if (b.shape === 'sphere') reach = b.size[0];
			else if (b.shape === 'capsule')
				reach = Math.abs(qrot(q, [0, b.size[1] / 2, 0])[i]) + b.size[0];
			else
				reach = [0, 1, 2].reduce((sum, axis) => {
					const edge: Vec3 = [0, 0, 0];
					edge[axis] = e[axis];
					return sum + Math.abs(qrot(q, edge)[i]);
				}, 0);
			min[i] = Math.min(min[i], b.pos[i] - reach);
			max[i] = Math.max(max[i], b.pos[i] + reach);
		}
	}
	return {
		length: round(max[0] - min[0], 3),
		height: round(max[1] - min[1], 3),
		width: round(max[2] - min[2], 3)
	};
}

/** Bodies without a counterpart of the same size and mass on the other side. */
function unpaired(creature: CreatureDef): string[] {
	const near = (a: number, b: number) => Math.abs(a - b) < 0.002;
	return creature.bodies.flatMap((a, index) =>
		creature.bodies.some(
			(b) =>
				a.shape === b.shape &&
				near(a.mass, b.mass) &&
				a.size.every((x, i) => near(x, b.size[i])) &&
				near(a.pos[0], b.pos[0]) &&
				near(a.pos[1], b.pos[1]) &&
				near(a.pos[2], -b.pos[2])
		)
			? []
			: bodyLabel(index)
	);
}

export function describeCritter(creature: CreatureDef, test: CritterTest) {
	const s = creature.sensors;
	const names = (bodies: number[]) => bodies.map(bodyLabel).join(', ');
	const senses = [
		s.a && 'joint angles (a)',
		s.v && 'joint speeds (v)',
		s.g && 'gravity direction (g)',
		s.w && 'rotation (w)',
		s.d && 'direction of the goal (d)',
		s.acc && 'acceleration (acc)',
		s.c.length && `touch (c): ${names(s.c)}`,
		s.load.length && `load (load): ${names(s.load)}`,
		s.r.length && `distance (r): ${names(s.r.map((r) => r.body))}`
	].filter((x): x is string => typeof x === 'string');
	const size = measure(creature);
	const lopsided = unpaired(creature);
	return {
		species: speciesName(creature),
		size,
		mass: round(
			creature.bodies.reduce((sum, b) => sum + b.mass, 0),
			3
		),
		bodies: creature.bodies.length,
		actuators: test.joints.length,
		eyes: creature.eyes.length,
		senses,
		notMirrored: lopsided,
		standing: {
			tiltDegrees: test.stand.uprightDegrees,
			sink: test.stand.sink,
			drift: test.stand.drift
		},
		joints: test.joints.map(({ actuator, joint, range, reached, motion }) => ({
			actuator,
			joint,
			range,
			reached,
			motion
		})),
		simpleGaits: test.gait,
		warnings: findProblems(creature, test, size.height, lopsided)
	};
}

function findProblems(
	creature: CreatureDef,
	{ stand, joints, gait }: CritterTest,
	height: number,
	lopsided: string[]
): string[] {
	const problems: string[] = [];
	if (stand.uprightDegrees > 30)
		problems.push(
			`it tips over ${stand.uprightDegrees} degrees when it stands still for ${STAND_SECONDS} s. Widen or lengthen the feet, or lower the weight, unless brains should do the balancing.`
		);
	else if (stand.sink > Math.max(0.03, height * 0.15))
		problems.push(`it sinks ${stand.sink} m when it stands still: joints or feet give way.`);
	if (stand.drift > 0.15)
		problems.push(`it slides or rolls ${stand.drift} m when it stands still.`);
	stand.sag.forEach((degrees, i) => {
		if (degrees > 10)
			problems.push(
				`actuator ${i} (${joints[i].joint}) sags ${degrees} degrees under the creature's own weight: raise its stiffness or torque, or make the creature lighter.`
			);
	});
	for (const j of joints) {
		if (j.range[1] - j.range[0] < 5) {
			problems.push(
				`actuator ${j.actuator} (${j.joint}) can hardly move: its range is ${j.range.join(' to ')}.`
			);
			continue;
		}
		const missed = j.range.filter((limit, i) => Math.abs(limit - j.reached[i]) > 8);
		if (missed.length)
			problems.push(
				`actuator ${j.actuator} (${j.joint}) was asked for ${j.range.join(' and ')} degrees but reached ${j.reached.join(' and ')}: the body is probably in the way, or the joint is too weak or slow.`
			);
	}
	if (!joints.length) problems.push('it has no hinge joints, so a brain cannot move it.');
	else if (gait.best < 0.2)
		problems.push(
			`${gait.tried} simple gaits moved it at most ${gait.best} m in ${gait.seconds} s. A better brain may do more, but check that its joints can push it forward.`
		);
	if (lopsided.length && lopsided.length < creature.bodies.length)
		problems.push(`left and right differ: no mirrored counterpart for ${lopsided.join(', ')}.`);
	if (!creature.eyes.length) problems.push('it has no eyes, so players cannot see where it looks.');
	creature.eyes.forEach((e, i) => {
		const depth = pointShapeDistance(creature.bodies[e.body], e.at);
		if (depth < -e.radius) problems.push(`eye ${i} is hidden inside its body.`);
		else if (depth > e.radius) problems.push(`eye ${i} floats ${round(depth, 3)} m off its body.`);
	});
	const looking = creature.eyes.reduce(
		(sum, e) => sum + qrot(qeulerDeg(creature.bodies[e.body].rot), e.at)[0],
		0
	);
	if (creature.eyes.length && looking < 0)
		problems.push('the eyes are at the back of their body: forward is +x.');
	return problems;
}

export function formatCritter(r: ReturnType<typeof describeCritter>): string {
	return [
		`CRITTER  ${r.species}`,
		`size          ${r.size.length} m long, ${r.size.height} m tall, ${r.size.width} m wide; ${r.mass} kg`,
		`parts         ${r.bodies} bodies, ${r.actuators} actuators, ${r.eyes} eyes`,
		`mirrored      ${r.notMirrored.length ? `no, see ${r.notMirrored.join(', ')}` : 'yes, left and right match'}`,
		`senses        ${r.senses.join('; ') || 'none'}`,
		'',
		'TRIED OUT',
		`standing      after ${STAND_SECONDS} s: tilted ${r.standing.tiltDegrees} degrees, sank ${r.standing.sink} m, moved ${r.standing.drift} m`,
		`simple gaits  best of ${r.simpleGaits.tried}: ${r.simpleGaits.best} m in ${r.simpleGaits.seconds} s`,
		'joints        limits and reached angles in degrees; motion of the limb from command -1 to +1',
		...r.joints.map(
			(j) =>
				`  ${String(j.actuator).padStart(2)} ${j.joint.padEnd(18)} ${j.range.join(' to ').padEnd(12)} reached ${j.reached.join(' to ').padEnd(12)} ${j.motion}`
		),
		'',
		...(r.warnings.length
			? ['CHECK THESE', ...r.warnings.map((w) => `  - ${w}`)]
			: ['No warnings.'])
	].join('\n');
}
