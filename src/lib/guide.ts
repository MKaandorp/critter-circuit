/** A guide followed by the parts of the format description that it needs, as plain text. */
export function guideWithFormat(
	guide: string,
	title: string,
	format: string,
	parts: [from: string, to: string][]
): Response {
	const sections = parts.map(([from, to]) => {
		const start = format.indexOf(`${from}\n`);
		const end = format.indexOf(`${to}\n`, start);
		if (start < 0 || end < 0)
			throw new Error(`challenge-format.md: "${from}" to "${to}" not found`);
		return format.slice(start, end);
	});
	return new Response(`${guide.trim()}\n\n---\n\n# ${title}\n\n${sections.join('')}`, {
		headers: { 'content-type': 'text/plain; charset=utf-8' }
	});
}
