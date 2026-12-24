/**
 * Draws a creature as a PNG: from four sides at the start, again after standing
 * still, and every joint at both ends of its range.
 */
import { normalizeWorld, type CreatureDef } from '../../packages/challenges/index.ts';
import { spawnPoses } from '../../packages/simulation/index.ts';
import { vdot, vnorm, type Vec3 } from '../../packages/shared/math.ts';
import type { CritterTest } from './critter.ts';
import {
	Panel,
	bodyQuads,
	cameraAxes,
	creatureQuads,
	encodePng,
	type Color,
	type Pose,
	type Quad
} from './render.ts';

const WIDTH = 1400;
const LABEL = 22;
const GRID: Color = [226, 222, 234];
const RESTING: Color = [205, 200, 216];
const MOVING: Color = [255, 122, 72];

const VIEWS: { name: string; view: Vec3 }[] = [
	{ name: 'angled', view: vnorm([-1, -0.6, -1]) },
	{ name: 'right side', view: [0, 0, -1] },
	{ name: 'front', view: [-1, 0, 0] },
	{ name: 'top', view: [0, -1, 0] }
];

/** Fits the layers in a square tile, with grid lines every 10 cm. */
function tile(label: string, size: number, layers: Quad[][], view: Vec3, metres: number): Panel {
	const panel = new Panel(size, size + LABEL);
	const { right, up } = cameraAxes(view);
	const points = layers.flat().flatMap((q) => q.corners);
	const middle = (axis: Vec3) => {
		const along = points.map((p) => vdot(p, axis));
		return (along.reduce((a, b) => Math.min(a, b)) + along.reduce((a, b) => Math.max(a, b))) / 2;
	};
	const [u0, v0] = [middle(right), middle(up)];
	const scale = (size - 24) / metres;
	const toScreen = (p: Vec3): [number, number] => [
		size / 2 + (vdot(p, right) - u0) * scale,
		LABEL + size / 2 - (vdot(p, up) - v0) * scale
	];
	if (VIEWS.findIndex((v) => v.view === view) > 0)
		for (let k = -200; k <= 200; k++) {
			const x = Math.round(size / 2 + (k * 0.1 - u0) * scale);
			const y = Math.round(LABEL + size / 2 - (k * 0.1 - v0) * scale);
			for (let i = LABEL; i < size + LABEL; i++) panel.set(x, i, GRID, Infinity);
			if (y >= LABEL) for (let i = 0; i < size; i++) panel.set(i, y, GRID, Infinity);
		}
	for (const layer of layers) {
		panel.newLayer();
		panel.quads(layer, view, toScreen, scale);
	}
	panel.text(label, 8, 6);
	return panel;
}

function row(tiles: Panel[]): Panel {
	const panel = new Panel(WIDTH, tiles[0].height);
	tiles.forEach((t, i) => panel.draw(t, i * t.width, 0));
	return panel;
}

export function drawCritter(creature: CreatureDef, test: CritterTest): Buffer {
	const start = spawnPoses({ world: normalizeWorld({}), creature }).poses;
	// One scale for everything, so that sizes can be compared.
	const metres = (poses: Pose[]) => {
		const points = creatureQuads(creature, poses).flatMap((q) => q.corners);
		return Math.max(
			...VIEWS.flatMap(({ view }) => Object.values(cameraAxes(view))).map((axis) => {
				const along = points.map((p) => vdot(p, axis));
				return along.reduce((a, b) => Math.max(a, b)) - along.reduce((a, b) => Math.min(a, b));
			})
		);
	};
	const big = Math.max(metres(start), metres(test.stand.poses));
	const views = (label: string, poses: Pose[]) =>
		row(
			VIEWS.map(({ name, view }) =>
				tile(`${label} ${name}`, WIDTH / 4, [creatureQuads(creature, poses)], view, big)
			)
		);
	const rows = [views('start', start), views('after 3 s', test.stand.poses)];

	const reach = Math.max(big, ...test.joints.flatMap((j) => j.poses.map(metres)));
	const hinges = creature.joints.filter((j) => j.type === 'hinge');
	const tiles = test.joints.flatMap((j) => {
		// Look along the hinge, so that the whole swing is visible.
		const axis = vnorm(hinges[j.actuator].axis);
		const { view } = VIEWS.slice(1).reduce((a, b) =>
			Math.abs(vdot(b.view, axis)) > Math.abs(vdot(a.view, axis)) + 1e-6 ? b : a
		);
		return j.poses.map((poses, end) => {
			const part = (moving: boolean, color: Color) =>
				creature.bodies.flatMap((b, i) =>
					j.moving.includes(i) === moving ? bodyQuads(b, poses[i], color) : []
				);
			const label = `joint ${j.actuator}: body ${j.moving[0]} ${end ? '+1' : '-1'}`;
			return tile(label, WIDTH / 7, [part(false, RESTING), part(true, MOVING)], view, reach);
		});
	});
	// Six tiles in a row keep the two ends of a joint side by side.
	for (let i = 0; i < tiles.length; i += 6) rows.push(row(tiles.slice(i, i + 6)));
	return encodePng(rows);
}
