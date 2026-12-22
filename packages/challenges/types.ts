import type { Vec3 } from '../shared/math.ts';

/**
 * Coordinate system (world and creature frames): right-handed, +Y up,
 * +X is forward for an objective heading of 0 degrees, +Z is to the right
 * (see docs/challenge-format.md). These types describe *normalized*
 * definitions: every optional field in the URL format has been filled in.
 * Lengths in metres, masses in kilograms, angles in degrees inside
 * definitions (radians in the brain API).
 */

// ------------------------------------------------------------------ world

export interface SimSettings {
	/** Physics steps per second (fixed timestep = 1 / physicsHz). */
	physicsHz: number;
	/** Brain think() calls per second. Must divide physicsHz. */
	brainHz: number;
	/** Simulated seconds. */
	duration: number;
	/** Rapier solver iterations per step. */
	solverIterations: number;
	/** Rapier internal PGS iterations per solver iteration. */
	pgsIterations: number;
}

export interface GroundDef {
	friction: number;
	restitution: number;
	/** Gaps in the ground along the X axis, as [startX, endX] pairs. */
	gaps: [number, number][];
	color: string;
}

export type ObstacleDef =
	| {
			type: 'box';
			pos: Vec3;
			size: Vec3;
			rot: Vec3;
			friction: number;
			restitution: number;
			color: string;
	  }
	| {
			/** Inclined plane starting at ground level at x, rising `rise` over `length`. */
			type: 'ramp';
			x: number;
			length: number;
			rise: number;
			width: number;
			/** Length of the flat platform at the top of the ramp. */
			top: number;
			friction: number;
			color: string;
	  }
	| {
			/** Raised flat platform spanning [x, x + length]. */
			type: 'platform';
			x: number;
			length: number;
			height: number;
			width: number;
			friction: number;
			color: string;
	  }
	| {
			/** Staircase starting at x. Each step is `depth` long and `height` tall. */
			type: 'steps';
			x: number;
			count: number;
			depth: number;
			height: number;
			width: number;
			friction: number;
			color: string;
	  }
	| {
			/** Seeded random small blocks in [x0, x1] x [-width/2, width/2]. */
			type: 'scatter';
			x0: number;
			x1: number;
			width: number;
			count: number;
			/** Min / max block edge length. */
			size: [number, number];
			/** Min / max block height. */
			height: [number, number];
			color: string;
	  };

export interface ObjectiveDef {
	/** Only 'forward' is implemented in format version 1. */
	type: 'forward';
	/** Heading of the forward direction in degrees around +Y (0 = +X, 90 = -Z). */
	heading: number;
}

export interface WorldDef {
	name: string;
	/** Gravity magnitude in m/s^2, pointing along -Y. */
	gravity: number;
	seed: number;
	sim: SimSettings;
	ground: GroundDef;
	/** Spawn point [x, y, z] on the surface and yaw in degrees. */
	start: [number, number, number, number];
	objective: ObjectiveDef;
	obstacles: ObstacleDef[];
	sky: string;
}

// --------------------------------------------------------------- creature

export type Shape = 'box' | 'sphere' | 'capsule';

export interface BodyDef {
	name: string;
	shape: Shape;
	/**
	 * box: [x, y, z] full edge lengths
	 * sphere: [radius]
	 * capsule: [radius, length of the cylindrical part]; axis is local Y
	 */
	size: number[];
	mass: number;
	/** Centre position in the creature frame. */
	pos: Vec3;
	/** Euler rotation in degrees (X, then Y, then Z). */
	rot: Vec3;
	friction: number;
	restitution: number;
	color: string;
}

export interface HingeJointDef {
	type: 'hinge';
	name: string;
	parent: number;
	child: number;
	/** Joint anchor in the creature frame (shared attachment point). */
	at: Vec3;
	/** Hinge axis in the creature frame. Positive angles follow the right-hand rule. */
	axis: Vec3;
	/** Joint limits in degrees, relative to the initial pose. */
	min: number;
	max: number;
	/** Maximum motor torque in N*m. */
	torque: number;
	/** Maximum target slew rate in rad/s. */
	speed: number;
	/** Position-servo stiffness in N*m/rad. */
	stiffness: number;
	/** Servo damping in N*m*s/rad. */
	damping: number;
}

export interface FixedJointDef {
	type: 'fixed';
	name: string;
	parent: number;
	child: number;
	at: Vec3;
}

export type JointDef = HingeJointDef | FixedJointDef;

export interface RaySensorDef {
	body: number;
	/** Origin in the body's local frame. */
	from: Vec3;
	/** Direction in the body's local frame. */
	dir: Vec3;
	/** Maximum distance in metres. */
	range: number;
}

export interface SensorDef {
	/** Joint angles. */
	a: boolean;
	/** Joint angular velocities. */
	v: boolean;
	/** Bodies with contact sensors (indices into bodies). */
	c: number[];
	/** Gravity direction in root-local frame. */
	g: boolean;
	/** Root angular velocity in root-local frame. */
	w: boolean;
	/** Objective direction in root-local frame. */
	d: boolean;
	/** Distance sensors. */
	r: RaySensorDef[];
	/** Linear acceleration of the root body in root-local frame. */
	acc: boolean;
	/** Bodies with load sensors (indices into bodies). */
	load: number[];
}

export interface EyeDef {
	body: number;
	/** Position in the body's local frame. */
	at: Vec3;
	radius: number;
}

export interface CreatureDef {
	name: string;
	bodies: BodyDef[];
	joints: JointDef[];
	sensors: SensorDef;
	eyes: EyeDef[];
}

export interface Challenge {
	world: WorldDef;
	creature: CreatureDef;
}
