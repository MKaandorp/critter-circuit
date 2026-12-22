/**
 * Measures a course the way a creature meets it: along the lane that starts at
 * the spawn point and runs in the objective's direction. Used to check that a
 * course matches what was asked for. Nothing here influences a simulation.
 */
import {
	DEG,
	datan2,
	qconj,
	qeulerDeg,
	qmul,
	qrot,
	qrotInv,
	round,
	type Vec3
} from '../shared/math.ts';
import type { WorldDef } from './types.ts';
import { PIT_DEPTH, buildStaticBoxes, type StaticBox } from './world-geometry.ts';

/** Obstacles at least this much higher than the lane count as a side wall. */
const WALL_HEIGHT = 0.15;
const MAX_SIDE = 5;
const SAMPLE = 0.02;
/** Keeps samples off the seams between adjoining blocks. */
const OFFSET = 0.003;

export interface LanePoint {
	/** Distance from the start along the lane. */
	x: number;
	/** Height of the surface; -2 is the bottom of a gap. */
	height: number;
	/** Free space above the surface, or null if nothing is overhead. */
	headroom: number | null;
	/** Distance to a wall on each side, or null if open for 5 m. */
	left: number | null;
	right: number | null;
}

export interface CourseReport {
	/** Where the obstacles start and end along the lane, or null without obstacles. */
	extent: [number, number] | null;
	highest: number;
	/** Sudden height differences of at least 1 cm. */
	steps: { x: number; rise: number }[];
	slopes: { from: number; to: number; degrees: number }[];
	gaps: { from: number; to: number }[];
	lane: LanePoint[];
}

/** Static boxes in lane coordinates: x forward from the start, z to the right. */
export function laneBoxes(world: WorldDef): StaticBox[] {
	const heading = qeulerDeg([0, world.objective.heading, 0]);
	const [sx, , sz] = world.start;
	return buildStaticBoxes(world).map((b) => ({
		...b,
		pos: qrotInv(heading, [b.pos[0] - sx, b.pos[1], b.pos[2] - sz]),
		rot: qmul(qconj(heading), b.rot)
	}));
}

/** Extent of a box along each axis. */
export function boxBounds(b: StaticBox): { min: Vec3; max: Vec3 } {
	const axes = [
		qrot(b.rot, [b.half[0], 0, 0]),
		qrot(b.rot, [0, b.half[1], 0]),
		qrot(b.rot, [0, 0, b.half[2]])
	];
	const reach = [0, 1, 2].map((i) => axes.reduce((sum, a) => sum + Math.abs(a[i]), 0));
	return {
		min: [b.pos[0] - reach[0], b.pos[1] - reach[1], b.pos[2] - reach[2]],
		max: [b.pos[0] + reach[0], b.pos[1] + reach[1], b.pos[2] + reach[2]]
	};
}

/** Solid height ranges at a point of the course, merged and sorted from low to high. */
export function solidsAt(boxes: StaticBox[], x: number, z: number): [number, number][] {
	const found: [number, number][] = [];
	for (const b of boxes) {
		const o = qrotInv(b.rot, [x - b.pos[0], -b.pos[1], z - b.pos[2]]);
		const d = qrotInv(b.rot, [0, 1, 0]);
		let low = -Infinity;
		let high = Infinity;
		for (let i = 0; i < 3 && low < high; i++) {
			if (Math.abs(d[i]) < 1e-9) {
				if (Math.abs(o[i]) > b.half[i]) high = -Infinity;
				continue;
			}
			const a = (-b.half[i] - o[i]) / d[i];
			const c = (b.half[i] - o[i]) / d[i];
			low = Math.max(low, Math.min(a, c));
			high = Math.min(high, Math.max(a, c));
		}
		if (low < high) found.push([low, high]);
	}
	found.sort((a, b) => a[0] - b[0]);
	const merged: [number, number][] = [];
	for (const [low, high] of found) {
		const last = merged[merged.length - 1];
		if (last && low <= last[1] + 1e-6) last[1] = Math.max(last[1], high);
		else merged.push([low, high]);
	}
	return merged;
}

function surfaceAt(boxes: StaticBox[], x: number, z: number) {
	const solids = solidsAt(boxes, x, z);
	// What stands on the ground, or else the bottom of a gap.
	const onGround = solids.findIndex(([low, high]) => low < 0.02 && high > -0.02);
	const [floor, above] = solids.slice(Math.max(0, onGround));
	return {
		height: floor ? floor[1] : -PIT_DEPTH,
		headroom: floor && above ? above[0] - floor[1] : null
	};
}

export function measureCourse(world: WorldDef): CourseReport {
	const boxes = laneBoxes(world);
	const bounds = boxes.filter((b) => b.kind === 'obstacle').map(boxBounds);
	const extent: [number, number] | null = bounds.length
		? [
				round(Math.min(...bounds.map((b) => b.min[0])), 2),
				round(Math.max(...bounds.map((b) => b.max[0])), 2)
			]
		: null;
	const gapEnd = Math.max(0, ...world.ground.gaps.map((g) => g[1]));
	const length = Math.min(60, Math.max(10, (extent?.[1] ?? 0) + 1, gapEnd + 1));

	const steps: CourseReport['steps'] = [];
	const slopes: CourseReport['slopes'] = [];
	const gaps: CourseReport['gaps'] = [];
	let highest = 0;
	let before = surfaceAt(boxes, OFFSET, 0).height;
	for (let i = 1; i * SAMPLE <= length; i++) {
		const x = i * SAMPLE;
		const { height } = surfaceAt(boxes, x + OFFSET, 0);
		const rise = height - before;
		highest = Math.max(highest, height);
		if (height <= -PIT_DEPTH + 0.01) {
			const last = gaps[gaps.length - 1];
			if (last && x - last.to < SAMPLE * 1.5) last.to = round(x, 2);
			else gaps.push({ from: round(x, 2), to: round(x, 2) });
		} else if (before <= -PIT_DEPTH + 0.01) {
			// The far edge of a gap, not a step.
		} else if (Math.abs(rise) >= 0.01 && Math.abs(rise) > SAMPLE * 1.8) {
			steps.push({ x: round(x, 2), rise: round(rise, 3) });
		} else if (Math.abs(rise) > 1e-4) {
			const degrees = datan2(rise, SAMPLE) / DEG;
			const last = slopes[slopes.length - 1];
			if (last && x - last.to < SAMPLE * 1.5 && Math.abs(last.degrees - degrees) < 1)
				last.to = round(x, 2);
			else slopes.push({ from: round(x - SAMPLE, 2), to: round(x, 2), degrees: round(degrees, 1) });
		}
		before = height;
	}

	const wall = (x: number, floor: number, side: number): number | null => {
		for (let z = 0.05; z <= MAX_SIDE; z += 0.05)
			if (
				solidsAt(boxes, x, z * side).some(
					([low, high]) => high > floor + WALL_HEIGHT && low < floor + WALL_HEIGHT
				)
			)
				return round(z, 2);
		return null;
	};
	const lane: LanePoint[] = [];
	for (let x = 0; x <= length; x += 0.5) {
		const { height, headroom } = surfaceAt(boxes, x + OFFSET, 0);
		// Beside a gap, walls still stand on the ground.
		const level = height <= -PIT_DEPTH + 0.01 ? 0 : height;
		lane.push({
			x,
			height: round(height, 3),
			headroom: headroom === null ? null : round(headroom, 3),
			left: wall(x, level, -1),
			right: wall(x, level, 1)
		});
	}
	return {
		extent,
		highest: round(highest, 3),
		steps,
		// Single samples are edges of tilted blocks, not slopes.
		slopes: slopes.filter((s) => s.to - s.from > SAMPLE * 2.5),
		gaps,
		lane
	};
}
