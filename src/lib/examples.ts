import balance from '../../examples/brains/feedback.js?raw';
import still from '../../examples/brains/stationary.js?raw';
import wave from '../../examples/brains/periodic.js?raw';
import { CREATURES, WORLDS } from '../../packages/challenges/index.ts';
import { courseName, speciesName } from '../../packages/identity/index.ts';
import { DEFAULT_BRAIN, RUNNING_BRAIN } from './default-brain.ts';
import type { PartKind, Parts } from './parts.ts';

export type Example<K extends PartKind> = { label: string; about: string; part: Parts[K] };

/** Starting points, not a fixed list: every part can be changed or replaced. */
export const EXAMPLES: { [K in PartKind]: Example<K>[] } = {
	course: WORLDS.map((w) => ({ label: courseName(w.def), about: w.blurb, part: w.def })),
	critter: CREATURES.map((c) => ({ label: speciesName(c.def), about: c.blurb, part: c.def })),
	brain: [
		{ label: 'Gentle sway', about: 'Moves any critter a little', part: DEFAULT_BRAIN },
		{ label: 'Wave', about: 'Every joint follows a wave', part: wave },
		{ label: 'Balance', about: 'Uses senses to stay level', part: balance },
		{ label: 'Stand still', about: 'Does nothing, as a baseline', part: still },
		{
			label: 'Diagonal run',
			about: `Made for the ${speciesName(CREATURES[0].def)}`,
			part: RUNNING_BRAIN
		}
	]
};
