/**
 * Draws a course as a PNG, so that an AI assistant can look at what it made:
 * an angled view, a view from above and a cut through the middle of the lane.
 */
import { deflateSync } from 'node:zlib';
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
	qrot,
	qrotInv,
	vnorm,
	type Vec3
} from '../../packages/shared/math.ts';

type Color = [number, number, number];

const WIDTH = 1400;
const MARGIN = 24;
const INK: Color = [45, 38, 64];
/** Three-bit rows of a tiny font. */
const DIGIT_ROWS = [
	[7, 5, 5, 5, 7],
	[2, 6, 2, 2, 7],
	[7, 1, 7, 4, 7],
	[7, 1, 7, 1, 7],
	[5, 5, 7, 1, 1],
	[7, 4, 7, 1, 7],
	[7, 4, 7, 5, 7],
	[7, 1, 1, 1, 1],
	[7, 5, 7, 5, 7],
	[7, 5, 7, 1, 7]
];

const rgb = (hex: string): Color =>
	[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Color;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

class Panel {
	readonly pixels: Uint8Array;
	private readonly depth: Float64Array;
	readonly height: number;

	constructor(height: number) {
		this.height = Math.max(1, Math.round(height));
		this.pixels = new Uint8Array(WIDTH * this.height * 3).fill(255);
		this.depth = new Float64Array(WIDTH * this.height).fill(Infinity);
	}

	set(x: number, y: number, c: Color, depth = -Infinity) {
		if (x < 0 || y < 0 || x >= WIDTH || y >= this.height) return;
		const i = y * WIDTH + x;
		if (depth > this.depth[i]) return;
		this.depth[i] = depth;
		this.pixels.set(c, i * 3);
	}

	number(value: number, cx: number, top: number) {
		const text = String(value);
		let left = Math.round(cx - text.length * 4);
		for (const ch of text) {
			DIGIT_ROWS[Number(ch)].forEach((bits, row) => {
				for (let col = 0; col < 3; col++)
					if (bits & (4 >> col))
						for (let k = 0; k < 4; k++)
							this.set(left + col * 2 + (k & 1), top + row * 2 + (k >> 1), INK);
			});
			left += 8;
		}
	}

	/** A triangle of screen points [x, y, depth], coloured per pixel. */
	triangle(p: Vec3[], paint: (wa: number, wb: number, wc: number) => Color) {
		const [a, b, c] = p;
		const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
		if (Math.abs(area) < 1e-9) return;
		const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
		const y1 = Math.min(this.height - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
		const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
		const x1 = Math.min(WIDTH - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
		for (let y = y0; y <= y1; y++)
			for (let x = x0; x <= x1; x++) {
				const wb = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area;
				const wc = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area;
				const wa = 1 - wb - wc;
				if (wa < 0 || wb < 0 || wc < 0) continue;
				const depth = wa * a[2] + wb * b[2] + wc * c[2];
				if (depth <= this.depth[y * WIDTH + x]) this.set(x, y, paint(wa, wb, wc), depth);
			}
	}
}

/** The creature at the start, as boxes, to show the scale. */
function creatureBoxes(challenge: Challenge): StaticBox[] {
	const heading = qeulerDeg([0, challenge.world.objective.heading, 0]);
	const [sx, , sz] = challenge.world.start;
	return spawnPoses(challenge).poses.map(({ pos, rot }, i) => {
		const { shape, size, color } = challenge.creature.bodies[i];
		const half: Vec3 =
			shape === 'box'
				? [size[0] / 2, size[1] / 2, size[2] / 2]
				: shape === 'sphere'
					? [size[0], size[0], size[0]]
					: [size[0], size[1] / 2 + size[0], size[0]];
		return {
			pos: qrotInv(heading, [pos[0] - sx, pos[1], pos[2] - sz]),
			half,
			rot: qmul(qconj(heading), rot),
			friction: 1,
			restitution: 0,
			color,
			kind: 'obstacle'
		};
	});
}

export function drawCourse(challenge: Challenge): Buffer {
	const obstacles = laneBoxes(challenge.world).filter((b) => b.kind === 'obstacle');
	const bounds = obstacles.map(boxBounds);
	const gapEnd = Math.max(0, ...challenge.world.ground.gaps.map((g) => g[1]));
	const x0 = -2.5;
	const x1 = Math.min(60, Math.max(10, gapEnd + 1, ...bounds.map((b) => b.max[0] + 1)));
	const side = Math.min(
		6,
		Math.max(1.5, ...bounds.map((b) => Math.max(-b.min[2], b.max[2]) + 0.5))
	);
	const top = Math.min(20, Math.max(0.6, ...bounds.map((b) => b.max[1] + 0.2)));
	const bottom = challenge.world.ground.gaps.length ? -2.2 : -0.2;
	const scale = (WIDTH - 2 * MARGIN) / (x1 - x0);

	// The ground is far larger than the course: trim it to the part that is drawn.
	const solids = laneBoxes(challenge.world).map((b): StaticBox => {
		if (b.kind === 'obstacle' || challenge.world.objective.heading !== 0) return b;
		const from = Math.max(x0, b.pos[0] - b.half[0]);
		const to = Math.min(x1, b.pos[0] + b.half[0]);
		return {
			...b,
			pos: [(from + to) / 2, b.pos[1], 0],
			half: [Math.max(0, (to - from) / 2), b.half[1], side]
		};
	});
	const scene = [...solids.filter((b) => b.half[0] > 0), ...creatureBoxes(challenge)];
	const light = vnorm([-0.4, 1, 0.5]);

	const project = (view: Vec3, height: number, toScreen: (p: Vec3) => [number, number]) => {
		const panel = new Panel(height);
		for (const b of scene) {
			for (let axis = 0; axis < 3; axis++)
				for (const sign of [-1, 1]) {
					const unit: Vec3 = [0, 0, 0];
					unit[axis] = sign;
					const normal = qrot(b.rot, unit);
					if (dot(normal, view) >= 0) continue;
					const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
					const corners = [
						[-1, -1],
						[1, -1],
						[1, 1],
						[-1, 1]
					].map(([su, sv]) => {
						const local: Vec3 = [0, 0, 0];
						local[axis] = sign * b.half[axis];
						local[u] = su * b.half[u];
						local[v] = sv * b.half[v];
						const p = qrot(b.rot, local);
						return [p[0] + b.pos[0], p[1] + b.pos[1], p[2] + b.pos[2]] as Vec3;
					});
					const shade = 0.62 + 0.38 * Math.max(0, dot(normal, light));
					const base = rgb(b.color).map((x) => x * shade) as Color;
					for (const [i, j, k] of [
						[0, 1, 2],
						[0, 2, 3]
					]) {
						const w = [corners[i], corners[j], corners[k]];
						const screen = w.map((p): Vec3 => [...toScreen(p), dot(p, view)]);
						panel.triangle(screen, (wa, wb, wc) => {
							if (b.kind !== 'ground') return base;
							// Lines every metre, darker every five.
							const x = wa * w[0][0] + wb * w[1][0] + wc * w[2][0];
							const metre = Math.round(x);
							if (Math.abs(x - metre) * scale > 0.8) return base;
							return base.map((c) => c * (metre % 5 ? 0.88 : 0.65)) as Color;
						});
					}
				}
		}
		return panel;
	};
	const screenX = (x: number) => MARGIN + (x - x0) * scale;

	// Seen from behind the right side of the lane, looking down.
	const view = vnorm([0.35, -0.75, -1]);
	const right = vnorm([-view[2], 0, view[0]]);
	const up: Vec3 = [
		right[1] * view[2] - right[2] * view[1],
		right[2] * view[0] - right[0] * view[2],
		right[0] * view[1] - right[1] * view[0]
	];
	const corners = [x0, x1].flatMap((x) =>
		[bottom, top].flatMap((y) => [-side, side].map((z): Vec3 => [x, y, z]))
	);
	const us = corners.map((p) => dot(p, right));
	const vs = corners.map((p) => dot(p, up));
	const zoom = (WIDTH - 2 * MARGIN) / (Math.max(...us) - Math.min(...us));
	const angled = project(view, (Math.max(...vs) - Math.min(...vs)) * zoom + 2 * MARGIN, (p) => [
		MARGIN + (dot(p, right) - Math.min(...us)) * zoom,
		MARGIN + (Math.max(...vs) - dot(p, up)) * zoom
	]);

	const above = project([0, -1, 0], 2 * side * scale + 2 * MARGIN, (p) => [
		screenX(p[0]),
		MARGIN + (p[2] + side) * scale
	]);

	const cut = new Panel((top - bottom) * scale + 2 * MARGIN);
	const ground = rgb(challenge.world.ground.color);
	const screenY = (y: number) => MARGIN + (top - y) * scale;
	const all = laneBoxes(challenge.world);
	for (let px = MARGIN; px < WIDTH - MARGIN; px++) {
		const x = x0 + (px - MARGIN) / scale;
		for (const [low, high] of solidsAt(all, x, 0))
			for (
				let py = Math.max(MARGIN, Math.round(screenY(high)));
				py < Math.min(cut.height - MARGIN, screenY(low));
				py++
			)
				cut.set(px, py, screenY(0) <= py ? ground : [150, 120, 200]);
	}
	for (let x = 0; x <= x1; x++) {
		if (x1 > 30 && x % 5) continue;
		above.number(x, screenX(x), 6);
		cut.number(x, screenX(x), cut.height - MARGIN + 6);
	}

	return encodePng([angled, above, cut]);
}

/** node:zlib only has this from Node 20.15 on, and a missing import would break the whole CLI. */
function crc32(data: Uint8Array): number {
	let crc = 0xffffffff;
	for (const byte of data) {
		crc ^= byte;
		for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function encodePng(panels: Panel[]): Buffer {
	const rule = new Panel(2);
	for (let i = 0; i < WIDTH * 2; i++) rule.set(i % WIDTH, i < WIDTH ? 0 : 1, INK);
	const parts = panels.flatMap((p, i) => (i ? [rule, p] : [p]));
	const height = parts.reduce((sum, p) => sum + p.height, 0);
	const raw = Buffer.alloc((WIDTH * 3 + 1) * height);
	let row = 0;
	for (const p of parts)
		for (let y = 0; y < p.height; y++, row++)
			raw.set(p.pixels.subarray(y * WIDTH * 3, (y + 1) * WIDTH * 3), row * (WIDTH * 3 + 1) + 1);

	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE(crc32(body), body.length + 4);
		return out;
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(WIDTH, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(raw)),
		chunk('IEND', Buffer.alloc(0))
	]);
}
