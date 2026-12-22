/** `creature course`: check a course and describe it, for AI assistants that build one. */
import {
	measureCourse,
	type Challenge,
	type CourseReport
} from '../../packages/challenges/index.ts';
import { courseName, speciesName } from '../../packages/identity/index.ts';
import { round } from '../../packages/shared/math.ts';
import { spawnPoses } from '../../packages/simulation/index.ts';

/** Distances good brains reached in 10 s during development, per second. */
const TYPICAL_SPEED = 1.2;

export function describeCourse(challenge: Challenge) {
	const { world, creature } = challenge;
	const course = measureCourse(world);
	const heights = spawnPoses(challenge).poses.map((p) => p.pos[1] - world.start[1]);
	const creatureHeight = round(Math.max(...heights), 2);
	return {
		name: courseName(world),
		creature: { species: speciesName(creature), height: creatureHeight },
		durationSeconds: world.sim.duration,
		gravity: world.gravity,
		groundFriction: world.ground.friction,
		...course,
		warnings: findProblems(challenge, course, creatureHeight)
	};
}

function findProblems(
	{ world }: Challenge,
	course: CourseReport,
	creatureHeight: number
): string[] {
	const problems: string[] = [];
	const reach = TYPICAL_SPEED * world.sim.duration;
	const late = [
		...course.steps.map((s) => s.x),
		...course.slopes.map((s) => s.from),
		...course.gaps.map((g) => g.from)
	].filter((x) => x > reach);
	if (late.length)
		problems.push(
			`features from x=${Math.min(...late)} m may never be reached: good brains cover about ${round(reach, 0)} m in ${world.sim.duration} s. Move them closer or raise sim.duration (max 30).`
		);
	for (const s of course.steps)
		if (s.rise > creatureHeight / 2 && s.x <= reach)
			problems.push(
				`the step of ${s.rise} m at x=${s.x} m is more than half the creature's height (${creatureHeight} m), so it may be impossible to climb.`
			);
	for (const p of course.lane)
		if (p.headroom !== null && p.headroom < creatureHeight && p.x <= reach) {
			problems.push(
				`only ${p.headroom} m headroom at x=${p.x} m; the creature stands ${creatureHeight} m tall.`
			);
			break;
		}
	if (course.extent) {
		const [from, to] = course.extent;
		const inside = course.lane.filter(
			(p) => p.x >= Math.max(0, from) && p.x <= Math.min(to, reach)
		);
		for (const side of ['left', 'right'] as const) {
			const open = inside.filter((p) => p[side] === null);
			if (open.length)
				problems.push(
					`open on the ${side} at ${open.length} of ${inside.length} measured points (first at x=${open[0].x} m): creatures may leave the course or go around obstacles there. Add walls if that is not intended.`
				);
		}
	} else if (!course.gaps.length) problems.push('the course has no obstacles or gaps.');
	return problems;
}

export function formatCourse(r: ReturnType<typeof describeCourse>): string {
	const list = <T>(items: T[], f: (x: T) => string) => {
		if (!items.length) return 'none';
		const shown = items.slice(0, 15).map(f).join(', ');
		return items.length > 15 ? `${shown}, and ${items.length - 15} more` : shown;
	};
	const cell = (x: number | null, empty: string) => (x === null ? empty : x.toFixed(2)).padStart(9);
	return [
		`COURSE  ${r.name}: ${r.durationSeconds} s, gravity ${r.gravity} m/s^2, ground friction ${r.groundFriction}`,
		`creature      ${r.creature.species}, stands about ${r.creature.height} m tall`,
		`obstacles     ${r.extent ? `from x=${r.extent[0]} to x=${r.extent[1]} m` : 'none'}, lane rises to ${r.highest} m`,
		`steps         ${list(r.steps, (s) => `${s.rise > 0 ? '+' : ''}${s.rise} m at x=${s.x}`)}`,
		`slopes        ${list(r.slopes, (s) => `${s.degrees} deg from x=${s.from} to ${s.to}`)}`,
		`gaps          ${list(r.gaps, (g) => `x=${g.from} to ${g.to}`)}`,
		'',
		'LANE  (metres, along the middle; walls are at least 0.15 m high)',
		'        x   height headroom left wall right wall',
		...r.lane.map(
			(p) =>
				`${cell(p.x, '')}${cell(p.height, '')}${cell(p.headroom, 'open')}${cell(p.left, 'open')} ${cell(p.right, 'open')}`
		),
		'',
		...(r.warnings.length
			? ['CHECK THESE', ...r.warnings.map((w) => `  - ${w}`)]
			: ['No warnings.'])
	].join('\n');
}
