import {
	LIMITS,
	FORMAT_VERSION,
	PHYSICS_ENGINE,
	SANDBOX_ENGINE
} from '../../packages/shared/limits.ts';
import { DEG, round } from '../../packages/shared/math.ts';
import { buildStaticBoxes, type Challenge } from '../../packages/challenges/index.ts';
import { challengeId, type UrlSizeReport } from '../../packages/serialization/index.ts';
import { courseName, speciesName } from '../../packages/identity/index.ts';
import { creatureInfo } from '../../packages/simulation/info.ts';

export function inspectChallenge(challenge: Challenge, sizes: UrlSizeReport) {
	const { world: w, creature: c } = challenge;
	const info = creatureInfo(challenge);
	const hinges = c.joints.filter((j) => j.type === 'hinge');
	const boxes = buildStaticBoxes(w);
	const sensorOrder: Record<string, string[]> = {};
	if (c.sensors.a) sensorOrder.a = hinges.map((j) => `${j.name} angle (rad)`);
	if (c.sensors.v) sensorOrder.v = hinges.map((j) => `${j.name} angular velocity (rad/s)`);
	if (c.sensors.c.length)
		sensorOrder.c = c.sensors.c.map((i) => `${c.bodies[i].name} touching environment (0 or 1)`);
	if (c.sensors.g)
		sensorOrder.g = ['gravity direction x', 'y', 'z (unit vector, root-local frame)'];
	if (c.sensors.w) sensorOrder.w = ['root angular velocity x', 'y', 'z (rad/s, root-local frame)'];
	if (c.sensors.d)
		sensorOrder.d = ['objective direction x', 'y', 'z (unit vector, root-local frame)'];
	if (c.sensors.r.length) {
		sensorOrder.r = c.sensors.r.map(
			(r) =>
				`distance from ${c.bodies[r.body].name} along local [${r.dir.join(', ')}] (m, max ${r.range})`
		);
	}
	if (c.sensors.acc)
		sensorOrder.acc = [
			'acceleration x',
			'y',
			'z (m/s^2, mean since the last think, gravity not included, root-local frame)'
		];
	if (c.sensors.load.length)
		sensorOrder.load = c.sensors.load.map(
			(i) => `force on ${c.bodies[i].name} from the environment (N, mean since the last think)`
		);
	return {
		challengeId: challengeId(challenge),
		formatVersion: FORMAT_VERSION,
		objective: {
			type: w.objective.type,
			headingDegrees: w.objective.heading,
			description:
				'Score = forward displacement (m) of the mass-weighted centre of mass along the objective direction, measured after exactly ' +
				`${w.sim.duration} simulated seconds. Moving backwards gives a negative score. Lateral motion and path length do not count.`
		},
		world: {
			name: courseName(w),
			gravity: w.gravity,
			seed: w.seed,
			groundFriction: w.ground.friction,
			groundRestitution: w.ground.restitution,
			gaps: w.ground.gaps,
			start: { position: w.start.slice(0, 3), yawDegrees: w.start[3] },
			obstacles: w.obstacles,
			staticBoxes: boxes.length
		},
		simulation: {
			physicsHz: w.sim.physicsHz,
			brainHz: w.sim.brainHz,
			duration: w.sim.duration,
			solverIterations: w.sim.solverIterations,
			pgsIterations: w.sim.pgsIterations,
			physicsEngine: PHYSICS_ENGINE,
			sandbox: SANDBOX_ENGINE,
			coordinateSystem:
				'right-handed, +Y up, objective heading 0 = +X; root-local frame = frame of body 0'
		},
		creature: {
			species: speciesName(c),
			totalMass: round(c.bodies.reduce((a, b) => a + b.mass, 0)),
			bodies: c.bodies.map((b, i) => ({
				index: i,
				name: b.name,
				shape: b.shape,
				size: b.size,
				sizeMeaning:
					b.shape === 'box'
						? 'full edge lengths [x,y,z] m'
						: b.shape === 'sphere'
							? '[radius] m'
							: '[radius, cylinder length] m (axis = local Y)',
				mass: b.mass,
				position: b.pos,
				rotationDegrees: b.rot,
				friction: b.friction,
				restitution: b.restitution
			})),
			joints: c.joints.map((j) => {
				const base = {
					name: j.name,
					type: j.type,
					parent: c.bodies[j.parent].name,
					child: c.bodies[j.child].name,
					anchor: j.at
				};
				if (j.type === 'fixed') return base;
				return {
					...base,
					actuatorIndex: hinges.indexOf(j),
					axis: j.axis,
					minAngle: { degrees: j.min, radians: round(j.min * DEG, 6) },
					maxAngle: { degrees: j.max, radians: round(j.max * DEG, 6) },
					maxTorqueNm: j.torque,
					maxSpeedRadPerSec: j.speed,
					stiffnessNmPerRad: j.stiffness,
					dampingNmsPerRad: j.damping
				};
			})
		},
		actuators: info.actuators.map((a) => ({
			index: a.index,
			name: a.name,
			command: `-1 -> ${a.min} rad, 0 -> ${round((a.min + a.max) / 2, 6)} rad, +1 -> ${a.max} rad`
		})),
		sensors: sensorOrder,
		brainApi: {
			signature: 'function think(state) -> number[] (required); function init(creature) (optional)',
			commands: `Return an array of ${info.actuators.length} numbers in [-1, 1], one per actuator in actuator order. Each command sets the servo target angle linearly between the joint's min and max.`,
			invalidCommands:
				'NaN, missing or non-numeric entries -> 0; values outside [-1, 1] (including +/-Infinity) are clamped; a non-array return value means all zeros.',
			errors:
				'A syntax error or an exception in init() fails the evaluation (status "brain-error"). An exception in think() stops the brain: all commands become 0 for the rest of the run (status "brain-fault").',
			state: {
				t: 'elapsed simulated time (s)',
				dt: `controller timestep (s) = ${round(1 / w.sim.brainHz, 6)}`,
				...Object.fromEntries(
					Object.entries(sensorOrder).map(([k, v]) => [k, `${v.length} values`])
				)
			},
			environment:
				'QuickJS sandbox: no DOM, network, filesystem, Date or timers. Math.random is seeded from the world seed. console.log is captured (first 50 lines).'
		},
		limits: {
			brainCompressedBytes: LIMITS.compressed.brain,
			brainSourceBytesLocal: LIMITS.maxBrainSourceBytes,
			brainMemoryBytes: LIMITS.sandbox.memoryBytes,
			brainStackBytes: LIMITS.sandbox.stackBytes,
			cpuBudget: {
				unit: 'QuickJS interrupt ticks (~3,300 simple loop iterations each)',
				init: LIMITS.sandbox.initBudget,
				perThink: LIMITS.sandbox.thinkBudget,
				total: LIMITS.sandbox.totalBudget
			},
			watchdogMs: LIMITS.sandbox.watchdogMs
		},
		url: sizes
	};
}

export function formatInspect(r: ReturnType<typeof inspectChallenge>): string {
	const L: string[] = [];
	L.push(`Challenge ${r.challengeId}  (format v${r.formatVersion})`);
	L.push('');
	L.push(`OBJECTIVE  ${r.objective.description}`);
	L.push('');
	L.push(
		`COURSE  ${r.world.name}: gravity ${r.world.gravity} m/s^2, ground friction ${r.world.groundFriction}, ${r.world.obstacles.length} obstacle definitions (${r.world.staticBoxes} static boxes), seed ${r.world.seed}`
	);
	for (const o of r.world.obstacles) L.push(`  - ${JSON.stringify(o)}`);
	if (r.world.gaps.length) L.push(`  gaps along X: ${JSON.stringify(r.world.gaps)}`);
	L.push('');
	const s = r.simulation;
	L.push(
		`SIMULATION  physics ${s.physicsHz} Hz, brain ${s.brainHz} Hz, ${s.duration} s, solver ${s.solverIterations}x${s.pgsIterations}`
	);
	L.push(`  ${s.coordinateSystem}`);
	L.push('');
	L.push(
		`CREATURE  ${r.creature.species}, ${r.creature.bodies.length} bodies, total mass ${r.creature.totalMass} kg`
	);
	for (const b of r.creature.bodies) {
		L.push(
			`  [${b.index}] ${b.name.padEnd(12)} ${b.shape.padEnd(8)} size ${JSON.stringify(b.size)} (${b.sizeMeaning}), ${b.mass} kg, pos ${JSON.stringify(b.position)}`
		);
	}
	L.push('');
	L.push('JOINTS');
	for (const j of r.creature.joints) {
		if (j.type === 'fixed') {
			L.push(`  ${j.name}: fixed ${j.parent} -> ${j.child}`);
			continue;
		}
		const h = j as Extract<typeof j, { actuatorIndex: number }>;
		L.push(
			`  #${h.actuatorIndex} ${h.name.padEnd(10)} hinge ${h.parent} -> ${h.child}, axis ${JSON.stringify(h.axis)}, range [${h.minAngle.degrees}, ${h.maxAngle.degrees}] deg, ${h.maxTorqueNm} N*m max, ${h.maxSpeedRadPerSec} rad/s, servo k=${h.stiffnessNmPerRad} d=${h.dampingNmsPerRad}`
		);
	}
	L.push('');
	L.push('ACTUATORS (order of the array returned by think)');
	for (const a of r.actuators) L.push(`  [${a.index}] ${a.name}: ${a.command}`);
	L.push('');
	L.push('SENSORS (fields of the state passed to think)');
	L.push(`  t: ${r.brainApi.state.t}`);
	L.push(`  dt: ${r.brainApi.state.dt}`);
	for (const [k, v] of Object.entries(r.sensors)) {
		L.push(`  ${k}:`);
		v.forEach((x, i) => L.push(`    [${i}] ${x}`));
	}
	L.push('');
	L.push('BRAIN API');
	L.push(`  ${r.brainApi.signature}`);
	L.push(`  ${r.brainApi.commands}`);
	L.push(`  ${r.brainApi.invalidCommands}`);
	L.push(`  ${r.brainApi.errors}`);
	L.push(`  ${r.brainApi.environment}`);
	L.push('');
	const lim = r.limits;
	L.push(
		`LIMITS  brain <= ${lim.brainCompressedBytes} bytes compressed in a URL (${lim.brainSourceBytesLocal} bytes source locally), memory ${lim.brainMemoryBytes / 1048576} MiB, CPU ticks init ${lim.cpuBudget.init} / per think ${lim.cpuBudget.perThink} / total ${lim.cpuBudget.total}`
	);
	L.push('');
	L.push(
		`URL  ${r.url.segments.map((x) => `${x.name} ${x.bytes}/${x.limit} B`).join(', ')}, length ${r.url.urlLength} chars`
	);
	return L.join('\n');
}
