// TypeScript brains are transpiled (types stripped) before evaluation.
// Run: ./creature evaluate "<url>" examples/brains/periodic.ts
import type { BrainState, CreatureInfo } from './brain-api';

let n = 0;

export function init(creature: CreatureInfo): void {
	n = creature.actuators.length;
}

export function think(s: BrainState): number[] {
	const out: number[] = [];
	for (let i = 0; i < n; i++) out.push(0.8 * Math.sin(2 * Math.PI * 1.2 * s.t + i * 1.3));
	return out;
}
