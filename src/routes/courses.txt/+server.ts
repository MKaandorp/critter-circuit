import format from '../../../docs/challenge-format.md?raw';
import guide from '../../../docs/course-guide.md?raw';
import { guideWithFormat } from '../../lib/guide.ts';

export const prerender = true;

/** Everything an AI agent needs to build a course, as one plain-text page. */
export function GET() {
	return guideWithFormat(guide, 'Course format', format, [
		['## Coordinates and units', '## Objective']
	]);
}
