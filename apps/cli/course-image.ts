/**
 * Draws a course as a PNG, so that an AI assistant can look at what it made:
 * an angled view, a view from above and a cut through the middle of the lane.
 */
import {
	boxBounds,
	laneBoxes,
	solidsAt,
	type Challenge,
	type StaticBox
} from '../../packages/challenges/index.ts';
import { spawnPoses } from '../../packages/simulation/index.ts';
import {
	qconj,
	qeulerDeg,
	qmul,
	qrotInv,
	vdot,
	vnorm,
	type Vec3
} from '../../packages/shared/math.ts';
import {
	CHAR_WIDTH,
	Panel,
	boxQuads,
	cameraAxes,
	creatureQuads,
	encodePng,
	rgb
} from './render.ts';

const WIDTH = 1400;
const MARGIN = 24;

export function drawCourse(challenge: Challenge): Buffer {
	const { world, creature } = challenge;
	const boxes = laneBoxes(world);
	const bounds = boxes.filter((b) => b.kind === 'obstacle').map(boxBounds);
	const gapEnd = Math.max(0, ...world.ground.gaps.map((g) => g[1]));
	const x0 = -2.5;
	const x1 = Math.min(60, Math.max(10, gapEnd + 1, ...bounds.map((b) => b.max[0] + 1)));
	const side = Math.min(
		6,
		Math.max(1.5, ...bounds.map((b) => Math.max(-b.min[2], b.max[2]) + 0.5))
	);
	const top = Math.min(20, Math.max(0.6, ...bounds.map((b) => b.max[1] + 0.2)));
	const bottom = world.ground.gaps.length ? -2.2 : -0.2;
	const scale = (WIDTH - 2 * MARGIN) / (x1 - x0);

	// The ground is far larger than the course: trim it to the part that is drawn.
	const solids = boxes.map((b): StaticBox => {
		if (b.kind === 'obstacle' || world.objective.heading !== 0) return b;
		const from = Math.max(x0, b.pos[0] - b.half[0]);
		const to = Math.min(x1, b.pos[0] + b.half[0]);
		return {
			...b,
			pos: [(from + to) / 2, b.pos[1], 0],
			half: [Math.max(0, (to - from) / 2), b.half[1], side]
		};
	});
	// The creature at the start, for scale.
	const heading = qeulerDeg([0, world.objective.heading, 0]);
	const [sx, , sz] = world.start;
	const poses = spawnPoses(challenge).poses.map(({ pos, rot }) => ({
		pos: qrotInv(heading, [pos[0] - sx, pos[1], pos[2] - sz]),
		rot: qmul(qconj(heading), rot)
	}));
	const scene = [
		...solids.filter((b) => b.half[0] > 0).flatMap((b) => boxQuads(b, rgb(b.color))),
		...creatureQuads(creature, poses)
	];
	const screenX = (x: number) => MARGIN + (x - x0) * scale;

	// Seen from behind the right side of the lane, looking down.
	const view = vnorm([0.35, -0.75, -1]);
	const { right, up } = cameraAxes(view);
	const corners = [x0, x1].flatMap((x) =>
		[bottom, top].flatMap((y) => [-side, side].map((z): Vec3 => [x, y, z]))
	);
	const us = corners.map((p) => vdot(p, right));
	const vs = corners.map((p) => vdot(p, up));
	const zoom = (WIDTH - 2 * MARGIN) / (Math.max(...us) - Math.min(...us));
	const angled = new Panel(WIDTH, (Math.max(...vs) - Math.min(...vs)) * zoom + 2 * MARGIN);
	angled.quads(
		scene,
		view,
		(p) => [
			MARGIN + (vdot(p, right) - Math.min(...us)) * zoom,
			MARGIN + (Math.max(...vs) - vdot(p, up)) * zoom
		],
		scale
	);

	const above = new Panel(WIDTH, 2 * side * scale + 2 * MARGIN);
	above.quads(scene, [0, -1, 0], (p) => [screenX(p[0]), MARGIN + (p[2] + side) * scale], scale);

	const cut = new Panel(WIDTH, (top - bottom) * scale + 2 * MARGIN);
	const ground = rgb(world.ground.color);
	const screenY = (y: number) => MARGIN + (top - y) * scale;
	for (let px = MARGIN; px < WIDTH - MARGIN; px++) {
		const x = x0 + (px - MARGIN) / scale;
		for (const [low, high] of solidsAt(boxes, x, 0))
			for (
				let py = Math.max(MARGIN, Math.round(screenY(high)));
				py < Math.min(cut.height - MARGIN, screenY(low));
				py++
			)
				cut.set(px, py, screenY(0) <= py ? ground : [150, 120, 200]);
	}
	for (let x = 0; x <= x1; x++) {
		if (x1 > 30 && x % 5) continue;
		const left = screenX(x) - (String(x).length * CHAR_WIDTH) / 2;
		above.text(x, left, 6);
		cut.text(x, left, cut.height - MARGIN + 6);
	}

	return encodePng([angled, above, cut]);
}
