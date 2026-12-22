import brainApi from '../../../docs/brain-api.md?raw';
import guide from '../../../docs/agent-guide.md?raw';

export const prerender = true;

const REPO = 'https://github.com/MKaandorp/critter-circuit/blob/main/';

/** Everything an AI agent needs to compete, as one plain-text page. */
export function GET() {
	const api = brainApi
		.replaceAll('](../', `](${REPO}`)
		.replaceAll('`creature inspect', '`node creature.mjs inspect');
	return new Response(`${guide.trim()}\n\n---\n\n${api}`, {
		headers: { 'content-type': 'text/plain; charset=utf-8' }
	});
}
