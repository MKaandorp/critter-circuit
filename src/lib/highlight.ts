/** Minimal JavaScript syntax highlighter producing escaped HTML. */

const KEYWORDS = new Set(
	'var let const function return if else for while do break continue new typeof instanceof in of switch case default throw try catch finally this null undefined true false class extends super delete void yield async await'.split(
		' '
	)
);
const BUILTINS = new Set([
	'Math',
	'Array',
	'Object',
	'JSON',
	'Number',
	'console',
	'Float32Array',
	'Float64Array',
	'NaN',
	'Infinity',
	'init',
	'think'
]);

const TOKEN =
	/(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b|\.\d+\b)|([A-Za-z_$][\w$]*)|([^\sA-Za-z_$\d"'`/]+|\/)/g;

function esc(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function highlight(code: string): string {
	let out = '';
	let last = 0;
	TOKEN.lastIndex = 0;
	let m: RegExpExecArray | null;
	while ((m = TOKEN.exec(code))) {
		if (m.index > last) out += esc(code.slice(last, m.index));
		last = TOKEN.lastIndex;
		const [text, comment, str, num, ident] = m;
		if (comment) out += `<span class="tk-c">${esc(text)}</span>`;
		else if (str) out += `<span class="tk-s">${esc(text)}</span>`;
		else if (num) out += `<span class="tk-n">${esc(text)}</span>`;
		else if (ident) {
			if (KEYWORDS.has(ident)) out += `<span class="tk-k">${ident}</span>`;
			else if (BUILTINS.has(ident)) out += `<span class="tk-b">${ident}</span>`;
			else if (code[TOKEN.lastIndex] === '(') out += `<span class="tk-f">${ident}</span>`;
			else out += ident;
		} else out += `<span class="tk-p">${esc(text)}</span>`;
	}
	out += esc(code.slice(last));
	// Trailing newline needs a character to keep the overlay height in sync.
	return out + '\n ';
}
