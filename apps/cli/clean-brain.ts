/**
 * Rewrites a brain so that it holds no text by its author, for AI agents that
 * want to learn from a stranger's brain. Code in a link can address the agent
 * that reads it, in a comment, a string or even a variable name.
 *
 * This is a tokenizer, not a parser. It is safe by construction: only tokens
 * built here or found in the vocabulary below are printed, so code that it
 * misreads may break but can't get text through.
 */

const KEYWORDS =
	'async await break case catch class const continue debugger default delete do else extends false finally for function get if in instanceof let new null of return set static super switch this throw true try typeof undefined var void while with yield';
/** Fields of the state and of the creature description: see docs/brain-api.md. */
const API =
	'init think dt acc load bodies actuators sensors index shape size mass parent child axis min max maxTorque maxSpeed body from dir range brainHz duration objective type heading forward box sphere capsule';
const GLOBALS =
	'Array Boolean Error Float32Array Float64Array Infinity Int16Array Int32Array Int8Array JSON Map Math NaN Number Object Set String Uint16Array Uint32Array Uint8Array arguments console constructor globalThis isFinite isNaN parseFloat parseInt prototype';

const VOCABULARY = new Set([
	...`${KEYWORDS} ${API} ${GLOBALS} log use strict`.split(' '),
	...[Array, Map, Math, Number, Object, Set, String, JSON, Float64Array].flatMap((x) =>
		Object.getOwnPropertyNames(x)
	),
	...[Array, Function, Map, Number, RegExp, Set, String, Float64Array].flatMap((x) =>
		Object.getOwnPropertyNames(x.prototype)
	)
]);

/** After these, a slash divides; after anything else it starts a regular expression. */
const ENDS_VALUE = /^(?:[\w$]+|[)\]}"'`])$/;
const BEFORE_REGEX = new Set(
	'case delete do else in instanceof new of return throw typeof void yield await'.split(' ')
);

const TOKENS =
	/(?<space>\s+)|(?<comment>\/\/[^\n\r\u2028\u2029]*|\/\*[^]*?(?:\*\/|$))|(?<string>"(?:[^"\\\n]|\\[^])*"?|'(?:[^'\\\n]|\\[^])*'?)|(?<number>0[xXbBoO][\da-fA-F]+n?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?n?)|(?<word>[\p{ID_Start}$_][\p{ID_Continue}$]*)|(?<punctuation>[{}()[\];,<>=!+\-*%&|^~?:.])/uy;
const REGEX = /\/(?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/y;

export function cleanBrain(source: string): string {
	const names = new Map<string, string>();
	const rename = (word: string) => {
		if (word.length === 1 && /\w/.test(word)) return word;
		if (VOCABULARY.has(word)) return word;
		// No clash: words in the source that look like these are renamed as well.
		if (!names.has(word)) names.set(word, `v${names.size + 1}`);
		return names.get(word)!;
	};
	/** A string can be the name of a property. Other text is dropped. */
	const cleanString = (text: string) => {
		const content = text.slice(1, -1);
		if (/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(content)) return `'${rename(content)}'`;
		return /^[\d\s.,;:+-]*$/.test(content) && !/[\n\r]/.test(content) ? `'${content}'` : "''";
	};

	let at = 0;
	/** Cleans up to the end, or up to the brace that closes a `${` in a template. */
	const clean = (inTemplate: boolean): string => {
		let out = '';
		let last = '';
		let depth = 0;
		while (at < source.length) {
			if (source[at] === '`') {
				at++;
				out += '`';
				while (at < source.length && source[at] !== '`') {
					if (source.startsWith('${', at)) {
						at += 2;
						out += `\${${clean(true)}}`;
					} else at += source[at] === '\\' ? 2 : 1;
				}
				at++;
				out += '`';
				last = '`';
				continue;
			}
			TOKENS.lastIndex = at;
			const token = TOKENS.exec(source);
			if (!token) {
				REGEX.lastIndex = at;
				const divides = ENDS_VALUE.test(last) && !BEFORE_REGEX.has(last);
				const regex = divides ? null : REGEX.exec(source);
				if (regex)
					out += '/(?!)/'; // never matches
				else if (source[at] === '/') out += '/';
				// Anything else, such as an escape in a name, isn't needed in a brain.
				last = regex ? ')' : '/';
				at += regex ? regex[0].length : 1;
				continue;
			}
			const [text] = token;
			const { space, comment, string, number, word } = token.groups!;
			if (inTemplate && text === '}' && depth === 0) {
				at++;
				return out;
			}
			at += text.length;
			if (space) out += space.replace(/[^\n\t ]/g, '');
			else if (comment) out += comment.includes('\n') ? '\n' : ' ';
			else if (string) out += cleanString(string);
			else if (number) out += number;
			else if (word) out += rename(word);
			else {
				if (text === '{') depth++;
				if (text === '}') depth--;
				out += text;
			}
			if (!space && !comment) last = string ? "'" : text;
		}
		return out;
	};
	const lines = clean(false)
		.split('\n')
		.map((line) => line.trimEnd())
		.filter(Boolean);
	return lines.join('\n') + '\n';
}
