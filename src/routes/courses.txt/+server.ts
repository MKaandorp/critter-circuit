import format from '../../../docs/challenge-format.md?raw';
import guide from '../../../docs/course-guide.md?raw';

export const prerender = true;

/** Everything an AI agent needs to build a course, as one plain-text page. */
export function GET() {
	const start = format.indexOf('## Coordinates and units');
	const end = format.indexOf('## Objective');
	if (start < 0 || end < start) throw new Error('challenge-format.md: world sections not found');
	return new Response(`${guide.trim()}\n\n---\n\n# Course format\n\n${format.slice(start, end)}`, {
		headers: { 'content-type': 'text/plain; charset=utf-8' }
	});
}
