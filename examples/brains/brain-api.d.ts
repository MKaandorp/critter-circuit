/** Types for writing brains in TypeScript. See docs/brain-api.md. */

export type Vec3 = [number, number, number];

export interface BrainState {
	/** Elapsed simulated time in seconds. */
	t: number;
	/** Controller timestep in seconds (1 / brainHz). */
	dt: number;
	/** Joint angles (rad), actuator order. Relative to the spawn pose. */
	a?: number[];
	/** Joint angular velocities (rad/s), actuator order. */
	v?: number[];
	/** Contact sensors (0 or 1), in the order of creature.sensors.c. */
	c?: number[];
	/** Unit gravity direction in the root body's local frame ([0,-1,0] when level). */
	g?: Vec3;
	/** Root body angular velocity (rad/s) in its local frame. */
	w?: Vec3;
	/** Unit vector towards the objective in the root body's local frame. */
	d?: Vec3;
	/** Distance sensor readings (m); equal to the range when nothing is hit. */
	r?: number[];
	/** Root body acceleration (m/s^2) in its local frame, mean since the last think, without gravity. */
	acc?: Vec3;
	/** Force (N) from the environment on each load-sensing body, mean since the last think. */
	load?: number[];
}

export interface ActuatorInfo {
	index: number;
	/** Indices of the connected bodies. */
	parent: number;
	child: number;
	axis: Vec3;
	/** Joint limits in radians. Command -1 maps to min, +1 to max. */
	min: number;
	max: number;
	maxTorque: number;
	maxSpeed: number;
}

export interface CreatureInfo {
	bodies: {
		index: number;
		shape: 'box' | 'sphere' | 'capsule';
		size: number[];
		mass: number;
	}[];
	actuators: ActuatorInfo[];
	sensors: {
		a: number;
		v: number;
		/** Body indices. */
		c: number[];
		g: boolean;
		w: boolean;
		d: boolean;
		r: { body: number; from: Vec3; dir: Vec3; range: number }[];
		/** Present only if the creature has these sensors. */
		acc?: boolean;
		load?: number[];
	};
	brainHz: number;
	dt: number;
	duration: number;
	objective: { type: 'forward'; heading: number };
}

/** Optional. Called once before the first think(). */
export declare function init(creature: CreatureInfo): void;
/** Required. Called brainHz times per simulated second. Return one command in [-1, 1] per actuator. */
export declare function think(state: BrainState): number[];
