/**
 * Deterministic math helpers.
 *
 * Every function here uses only IEEE-754 basic operations (+, -, *, /, sqrt),
 * which are correctly rounded in every JavaScript engine. Transcendental
 * functions such as Math.sin or Math.atan2 are NOT guaranteed to return
 * identical bits across engines (V8, SpiderMonkey, JavaScriptCore), so any
 * value that can influence the physics simulation must be computed with the
 * functions below instead.
 */

export type Vec3 = [number, number, number];
/** Quaternion stored as [x, y, z, w]. */
export type Quat = [number, number, number, number];

export const PI = 3.141592653589793;
const HALF_PI = 1.5707963267948966;
const TWO_PI = 6.283185307179586;

/** Reduce an angle to [-PI, PI]. */
function wrapPi(x: number): number {
	if (x >= -PI && x <= PI) return x;
	const k = Math.floor((x + PI) / TWO_PI);
	return x - k * TWO_PI;
}

/** Taylor kernel for sin on [-PI/2, PI/2]; error < 1e-13. */
function sinKernel(x: number): number {
	const x2 = x * x;
	let term = x;
	let sum = x;
	for (let n = 1; n <= 10; n++) {
		term = (-term * x2) / (2 * n * (2 * n + 1));
		sum += term;
	}
	return sum;
}

export function dsin(x: number): number {
	x = wrapPi(x);
	if (x > HALF_PI) x = PI - x;
	else if (x < -HALF_PI) x = -PI - x;
	return sinKernel(x);
}

export function dcos(x: number): number {
	return dsin(x + HALF_PI);
}

const TAN_PI_12 = 0.2679491924311227;
const SQRT3 = 1.7320508075688772;

function atanKernel(x: number): number {
	// |x| <= tan(pi/12); Taylor series converges quickly.
	const x2 = x * x;
	let term = x;
	let sum = x;
	for (let n = 1; n <= 12; n++) {
		term = -term * x2;
		sum += term / (2 * n + 1);
	}
	return sum;
}

export function datan(x: number): number {
	if (x !== x) return NaN;
	let sign = 1;
	if (x < 0) {
		sign = -1;
		x = -x;
	}
	let offset = 0;
	let invert = false;
	if (x > 1) {
		x = 1 / x;
		invert = true;
	}
	if (x > TAN_PI_12) {
		x = (x * SQRT3 - 1) / (SQRT3 + x);
		offset = PI / 6;
	}
	let r = offset + atanKernel(x);
	if (invert) r = HALF_PI - r;
	return sign * r;
}

export function datan2(y: number, x: number): number {
	if (x > 0) return datan(y / x);
	if (x < 0) return y >= 0 ? datan(y / x) + PI : datan(y / x) - PI;
	if (y > 0) return HALF_PI;
	if (y < 0) return -HALF_PI;
	return 0;
}

export const DEG = PI / 180;

// ---------------------------------------------------------------- vectors

export function vlen(v: Vec3): number {
	return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
}

export function vnorm(v: Vec3): Vec3 {
	const l = vlen(v);
	return l > 0 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0];
}

export function vsub(a: Vec3, b: Vec3): Vec3 {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function vadd(a: Vec3, b: Vec3): Vec3 {
	return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function vdot(a: Vec3, b: Vec3): number {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vcross(a: Vec3, b: Vec3): Vec3 {
	return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// ------------------------------------------------------------ quaternions

export const QUAT_IDENTITY: Quat = [0, 0, 0, 1];

export function qmul(a: Quat, b: Quat): Quat {
	const [ax, ay, az, aw] = a;
	const [bx, by, bz, bw] = b;
	return [
		aw * bx + ax * bw + ay * bz - az * by,
		aw * by - ax * bz + ay * bw + az * bx,
		aw * bz + ax * by - ay * bx + az * bw,
		aw * bw - ax * bx - ay * by - az * bz
	];
}

export function qconj(q: Quat): Quat {
	return [-q[0], -q[1], -q[2], q[3]];
}

export function qnorm(q: Quat): Quat {
	const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
	return l > 0 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
}

/** Rotate vector v by unit quaternion q. */
export function qrot(q: Quat, v: Vec3): Vec3 {
	const [qx, qy, qz, qw] = q;
	const [vx, vy, vz] = v;
	// t = 2 * cross(q.xyz, v)
	const tx = 2 * (qy * vz - qz * vy);
	const ty = 2 * (qz * vx - qx * vz);
	const tz = 2 * (qx * vy - qy * vx);
	return [
		vx + qw * tx + (qy * tz - qz * ty),
		vy + qw * ty + (qz * tx - qx * tz),
		vz + qw * tz + (qx * ty - qy * tx)
	];
}

/** Rotate v by the inverse of unit quaternion q. */
export function qrotInv(q: Quat, v: Vec3): Vec3 {
	return qrot(qconj(q), v);
}

export function qaxisAngle(axis: Vec3, angle: number): Quat {
	const a = vnorm(axis);
	const s = dsin(angle / 2);
	return [a[0] * s, a[1] * s, a[2] * s, dcos(angle / 2)];
}

/** Euler angles in degrees, applied in X, then Y, then Z order (extrinsic). */
export function qeulerDeg(e: Vec3 | undefined): Quat {
	if (!e || (e[0] === 0 && e[1] === 0 && e[2] === 0)) return [0, 0, 0, 1];
	const qx = qaxisAngle([1, 0, 0], e[0] * DEG);
	const qy = qaxisAngle([0, 1, 0], e[1] * DEG);
	const qz = qaxisAngle([0, 0, 1], e[2] * DEG);
	return qnorm(qmul(qz, qmul(qy, qx)));
}

/** Shortest rotation taking unit vector a onto unit vector b. */
export function qfromTo(a: Vec3, b: Vec3): Quat {
	const d = vdot(a, b);
	if (d > 0.999999999) return [0, 0, 0, 1];
	if (d < -0.999999999) {
		// 180 degrees: pick any perpendicular axis.
		let axis = vcross([1, 0, 0], a);
		if (vlen(axis) < 1e-6) axis = vcross([0, 1, 0], a);
		axis = vnorm(axis);
		return [axis[0], axis[1], axis[2], 0];
	}
	const c = vcross(a, b);
	return qnorm([c[0], c[1], c[2], 1 + d]);
}

/** Signed twist angle of q around a unit axis, in (-PI, PI]. */
export function qtwist(q: Quat, axis: Vec3): number {
	const p = q[0] * axis[0] + q[1] * axis[1] + q[2] * axis[2];
	let w = q[3];
	let s = p;
	if (w < 0) {
		w = -w;
		s = -s;
	}
	return 2 * datan2(s, w);
}

// ------------------------------------------------------------- randomness

/** Seeded deterministic PRNG (mulberry32). Returns a function producing [0, 1). */
export function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// ----------------------------------------------------------------- hashing

/** FNV-1a 32-bit hash of a string, as 8 hex characters. */
export function fnv1a(text: string, seed = 0x811c9dc5): string {
	let h = seed >>> 0;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	return h.toString(16).padStart(8, '0');
}

/** 64-bit-ish identity hash built from two FNV-1a passes (16 hex chars). */
export function hash64(text: string): string {
	return fnv1a(text) + fnv1a(text, 0x050c5d1f);
}

export function round(x: number, decimals = 4): number {
	const f = 10 ** decimals;
	const r = Math.round(x * f) / f;
	return Object.is(r, -0) ? 0 : r;
}
