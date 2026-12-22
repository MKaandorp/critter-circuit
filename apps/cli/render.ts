/** A small software renderer without dependencies, so AI assistants can look at what they made. */
import { deflateSync } from 'node:zlib';
import type { BodyDef, CreatureDef, StaticBox } from '../../packages/challenges/index.ts';
import {
	dcos,
	dsin,
	qrot,
	vadd,
	vcross,
	vdot,
	vnorm,
	type Quat,
	type Vec3
} from '../../packages/shared/math.ts';

export type Color = [number, number, number];

export interface Pose {
	pos: Vec3;
	rot: Quat;
}

/** A flat, four-cornered piece of a surface in world coordinates. */
export interface Quad {
	corners: Vec3[];
	normal: Vec3;
	color: Color;
	/** Shows a line every metre. */
	ground?: boolean;
}

export const INK: Color = [45, 38, 64];

/** Three by five pixels per character, one octal digit per row. */
const FONT: Record<string, string> = {
	...Object.fromEntries(
		'75557 26227 71747 71717 55711 74717 74757 71111 75757 75717'
			.split(' ')
			.map((rows, i) => [String(i), rows])
	),
	...Object.fromEntries(
		'25755 65656 34443 65556 74647 74644 34553 55755 72227 11152 55655 44447 57755 65555 25552 65644 25563 65655 34216 72222 55557 55552 55775 55255 55222 71247'
			.split(' ')
			.map((rows, i) => [String.fromCharCode(65 + i), rows])
	),
	'-': '00700',
	'+': '02720',
	'.': '00002',
	_: '00007'
};
export const CHAR_WIDTH = 8;

export const rgb = (hex: string): Color =>
	[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Color;

export class Panel {
	readonly width: number;
	readonly height: number;
	readonly pixels: Uint8Array;
	private readonly depth: Float64Array;

	constructor(width: number, height: number) {
		this.width = Math.max(1, Math.round(width));
		this.height = Math.max(1, Math.round(height));
		this.pixels = new Uint8Array(this.width * this.height * 3).fill(255);
		this.depth = new Float64Array(this.width * this.height).fill(Infinity);
	}

	set(x: number, y: number, c: Color, depth = -Infinity) {
		if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
		const i = y * this.width + x;
		if (depth > this.depth[i]) return;
		this.depth[i] = depth;
		this.pixels.set(c, i * 3);
	}

	/** Whatever is drawn next covers what is there now. */
	newLayer() {
		this.depth.fill(Infinity);
	}

	text(value: string | number, left: number, top: number) {
		let x = Math.round(left);
		for (const ch of String(value).toUpperCase()) {
			[...(FONT[ch] ?? '00000')].forEach((bits, row) => {
				for (let col = 0; col < 3; col++)
					if (Number(bits) & (4 >> col))
						for (let k = 0; k < 4; k++)
							this.set(x + col * 2 + (k & 1), top + row * 2 + (k >> 1), INK);
			});
			x += CHAR_WIDTH;
		}
	}

	/** A triangle of screen points [x, y, depth], coloured per pixel. */
	private triangle(p: Vec3[], paint: (wa: number, wb: number, wc: number) => Color) {
		const [a, b, c] = p;
		const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
		if (Math.abs(area) < 1e-9) return;
		const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
		const y1 = Math.min(this.height - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
		const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
		const x1 = Math.min(this.width - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
		for (let y = y0; y <= y1; y++)
			for (let x = x0; x <= x1; x++) {
				const wb = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area;
				const wc = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area;
				const wa = 1 - wb - wc;
				if (wa < 0 || wb < 0 || wc < 0) continue;
				const depth = wa * a[2] + wb * b[2] + wc * c[2];
				if (depth <= this.depth[y * this.width + x]) this.set(x, y, paint(wa, wb, wc), depth);
			}
	}

	/** Draws surfaces as seen in the direction `view`; `scale` is pixels per metre. */
	quads(quads: Quad[], view: Vec3, toScreen: (p: Vec3) => [number, number], scale: number) {
		const light = vnorm([-0.4, 1, 0.5]);
		for (const quad of quads) {
			if (vdot(quad.normal, view) >= 0) continue;
			const shade = 0.62 + 0.38 * Math.max(0, vdot(quad.normal, light));
			const base = quad.color.map((x) => x * shade) as Color;
			for (const order of [
				[0, 1, 2],
				[0, 2, 3]
			]) {
				const w = order.map((i) => quad.corners[i]);
				const screen = w.map((p): Vec3 => [...toScreen(p), vdot(p, view)]);
				this.triangle(screen, (wa, wb, wc) => {
					if (!quad.ground) return base;
					// Lines every metre, darker every five.
					const x = wa * w[0][0] + wb * w[1][0] + wc * w[2][0];
					const metre = Math.round(x);
					if (Math.abs(x - metre) * scale > 0.8) return base;
					return base.map((c) => c * (metre % 5 ? 0.88 : 0.65)) as Color;
				});
			}
		}
	}

	draw(panel: Panel, left: number, top: number) {
		for (let y = 0; y < panel.height && top + y < this.height; y++)
			this.pixels.set(
				panel.pixels.subarray(y * panel.width * 3, (y + 1) * panel.width * 3),
				((top + y) * this.width + left) * 3
			);
	}
}

/** Screen axes for a viewing direction; for a view from above, forward (+x) points right. */
export function cameraAxes(view: Vec3): { right: Vec3; up: Vec3 } {
	const right: Vec3 =
		Math.abs(view[0]) + Math.abs(view[2]) < 1e-6 ? [1, 0, 0] : vnorm([-view[2], 0, view[0]]);
	return { right, up: vcross(right, view) };
}

export function boxQuads(b: Pick<StaticBox, 'pos' | 'half' | 'rot' | 'kind'>, color: Color) {
	const quads: Quad[] = [];
	for (let axis = 0; axis < 3; axis++)
		for (const sign of [-1, 1]) {
			const unit: Vec3 = [0, 0, 0];
			unit[axis] = sign;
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
				return vadd(qrot(b.rot, local), b.pos);
			});
			quads.push({ corners, normal: qrot(b.rot, unit), color, ground: b.kind === 'ground' });
		}
	return quads;
}

/** A sphere, or a capsule along the local Y axis if `length` is above 0. */
function roundQuads({ pos, rot }: Pose, radius: number, length: number, color: Color): Quad[] {
	const AROUND = 20;
	const RINGS = 6;
	const rings: { r: number; y: number; ny: number }[] = [];
	for (const end of [-1, 1])
		for (let i = 0; i <= RINGS; i++) {
			const a = ((end < 0 ? i - RINGS : i) / RINGS) * (Math.PI / 2);
			rings.push({ r: dcos(a), y: dsin(a) * radius + (end * length) / 2, ny: dsin(a) });
		}
	const quads: Quad[] = [];
	const at = (ring: (typeof rings)[number], k: number): Vec3 => {
		const a = (k / AROUND) * 2 * Math.PI;
		return [ring.r * dcos(a), ring.ny, ring.r * dsin(a)];
	};
	for (let i = 0; i + 1 < rings.length; i++)
		for (let k = 0; k < AROUND; k++) {
			const [low, high] = [rings[i], rings[i + 1]];
			const normals = [at(low, k), at(low, k + 1), at(high, k + 1), at(high, k)];
			const corners = normals.map((n, j) =>
				vadd(qrot(rot, [n[0] * radius, (j < 2 ? low : high).y, n[2] * radius]), pos)
			);
			const mean = normals.reduce((a, b) => vadd(a, b), [0, 0, 0] as Vec3);
			quads.push({ corners, normal: qrot(rot, vnorm(mean)), color });
		}
	return quads;
}

export function bodyQuads(body: BodyDef, pose: Pose, color: Color = rgb(body.color)): Quad[] {
	const { shape, size } = body;
	if (shape === 'box')
		return boxQuads(
			{ ...pose, half: [size[0] / 2, size[1] / 2, size[2] / 2], kind: 'obstacle' },
			color
		);
	return roundQuads(pose, size[0], shape === 'capsule' ? size[1] : 0, color);
}

export function creatureQuads(creature: CreatureDef, poses: Pose[]): Quad[] {
	const quads = creature.bodies.flatMap((b, i) => bodyQuads(b, poses[i]));
	for (const eye of creature.eyes) {
		const { pos, rot } = poses[eye.body];
		const place = (forward: number): Pose => ({
			pos: vadd(pos, qrot(rot, [eye.at[0] + forward, eye.at[1], eye.at[2]])),
			rot
		});
		quads.push(...roundQuads(place(0), eye.radius, 0, [255, 255, 255]));
		quads.push(...roundQuads(place(eye.radius * 0.6), eye.radius * 0.55, 0, [20, 16, 30]));
	}
	return quads;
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

/** Stacks panels of equal width from top to bottom, separated by a line. */
export function encodePng(panels: Panel[]): Buffer {
	const { width } = panels[0];
	const height = panels.reduce((sum, p) => sum + p.height + 2, -2);
	const page = new Panel(width, height);
	page.pixels.fill(0);
	let top = 0;
	for (const p of panels) {
		page.draw(p, 0, top);
		top += p.height + 2;
	}
	const raw = Buffer.alloc((width * 3 + 1) * height);
	for (let y = 0; y < height; y++)
		raw.set(page.pixels.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);

	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE(crc32(body), body.length + 4);
		return out;
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(raw)),
		chunk('IEND', Buffer.alloc(0))
	]);
}
