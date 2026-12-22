import format from '../../../docs/challenge-format.md?raw';
import guide from '../../../docs/critter-guide.md?raw';
import { guideWithFormat } from '../../lib/guide.ts';

export const prerender = true;

/** Everything an AI agent needs to build a critter, as one plain-text page. */
export function GET() {
	return guideWithFormat(guide, 'Critter format', format, [
		['## Coordinates and units', '## World'],
		['## Creature', '## Built-in challenges']
	]);
}
