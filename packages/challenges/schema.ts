/**
 * A tiny declarative schema used for three things at once:
 *  - validating untrusted definitions (with helpful, path-qualified errors)
 *  - normalizing them (filling defaults, rounding numbers)
 *  - producing a canonical compact form (fixed key order, defaults omitted)
 *
 * Canonical form = JSON.stringify(compact(normalize(x))). Two definitions that
 * describe the same thing always produce the same canonical text.
 */

import { round } from '../shared/math.ts';

/**
 * `message` never repeats text from the input: definitions in links come from
 * strangers, and AI agents read these messages. `quote` holds such text, for
 * people who check a definition of their own.
 */
export class ValidationError extends Error {
	readonly path: string;
	readonly quote: string | undefined;
	constructor(path: string, message: string, quote?: string) {
		super(path ? `${path}: ${message}` : message);
		this.name = 'ValidationError';
		this.path = path;
		this.quote = quote;
	}

	/** The message with the text it is about: only for a definition that someone wrote themselves. */
	get detailed(): string {
		return this.quote === undefined
			? this.message
			: `${this.message}: ${JSON.stringify(this.quote)}`;
	}
}

export type Spec =
	| { k: 'num'; min: number; max: number; dp?: number }
	| { k: 'int'; min: number; max: number }
	| { k: 'bool' }
	| { k: 'color' }
	| { k: 'enum'; values: readonly string[] }
	| { k: 'tuple'; items: Spec[] }
	| { k: 'list'; item: Spec; max: number; min?: number; len?: number }
	| { k: 'obj'; fields: Field[] }
	| { k: 'union'; tag: string; variants: Record<string, Field[]> };

/** [key, spec, default]. A field without a default is required. */
export type Field = [string, Spec, unknown?];

export const num = (min: number, max: number, dp = 4): Spec => ({ k: 'num', min, max, dp });
export const int = (min: number, max: number): Spec => ({ k: 'int', min, max });
export const bool: Spec = { k: 'bool' };
export const color: Spec = { k: 'color' };
export const oneOf = (...values: string[]): Spec => ({ k: 'enum', values });
export const tuple = (...items: Spec[]): Spec => ({ k: 'tuple', items });
export const list = (item: Spec, max: number, min = 0): Spec => ({ k: 'list', item, max, min });
export const obj = (fields: Field[]): Spec => ({ k: 'obj', fields });
export const union = (tag: string, variants: Record<string, Field[]>): Spec => ({
	k: 'union',
	tag,
	variants
});

const COLOR_RE = /^#[0-9a-f]{6}$/;

function typeName(v: unknown): string {
	if (v === null) return 'null';
	if (Array.isArray(v)) return 'array';
	return typeof v;
}

function normalizeFields(
	fields: Field[],
	input: unknown,
	path: string,
	tag?: string
): Record<string, unknown> {
	if (typeof input !== 'object' || input === null || Array.isArray(input)) {
		throw new ValidationError(path, `expected an object, got ${typeName(input)}`);
	}
	const src = input as Record<string, unknown>;
	const known = new Set(fields.map((f) => f[0]));
	if (tag) known.add(tag);
	for (const key of Object.keys(src)) {
		if (!known.has(key)) {
			throw new ValidationError(path, `unknown property (allowed: ${[...known].join(', ')})`, key);
		}
	}
	const out: Record<string, unknown> = {};
	if (tag) out[tag] = src[tag];
	for (const [key, spec, def] of fields) {
		const p = path ? `${path}.${key}` : key;
		let v = src[key];
		if (v === undefined) {
			if (def === undefined) throw new ValidationError(p, 'is required');
			v = structuredClone(def);
		}
		out[key] = normalize(spec, v, p);
	}
	return out;
}

export function normalize(spec: Spec, v: unknown, path = ''): unknown {
	switch (spec.k) {
		case 'num': {
			if (typeof v !== 'number' || !Number.isFinite(v)) {
				throw new ValidationError(path, `expected a finite number, got ${typeName(v)}`);
			}
			const r = round(v, spec.dp ?? 4);
			if (r < spec.min || r > spec.max) {
				throw new ValidationError(
					path,
					`${r} is outside the allowed range [${spec.min}, ${spec.max}]`
				);
			}
			return r;
		}
		case 'int': {
			if (typeof v !== 'number' || !Number.isInteger(v)) {
				throw new ValidationError(
					path,
					`expected an integer, got ${typeof v === 'number' ? v : typeName(v)}`
				);
			}
			if (v < spec.min || v > spec.max) {
				throw new ValidationError(
					path,
					`${v} is outside the allowed range [${spec.min}, ${spec.max}]`
				);
			}
			return v;
		}
		case 'bool':
			if (typeof v !== 'boolean')
				throw new ValidationError(path, `expected a boolean, got ${typeName(v)}`);
			return v;
		case 'color':
			if (typeof v !== 'string' || !COLOR_RE.test(v.toLowerCase())) {
				throw new ValidationError(path, `expected a color like "#ff8800"`);
			}
			return v.toLowerCase();
		case 'enum':
			if (typeof v !== 'string' || !spec.values.includes(v)) {
				throw new ValidationError(
					path,
					`expected one of ${spec.values.map((s) => `"${s}"`).join(', ')}`
				);
			}
			return v;
		case 'tuple': {
			if (!Array.isArray(v) || v.length !== spec.items.length) {
				throw new ValidationError(path, `expected an array of length ${spec.items.length}`);
			}
			return spec.items.map((s, i) => normalize(s, v[i], `${path}[${i}]`));
		}
		case 'list': {
			if (!Array.isArray(v))
				throw new ValidationError(path, `expected an array, got ${typeName(v)}`);
			if (v.length > spec.max)
				throw new ValidationError(path, `at most ${spec.max} entries allowed, got ${v.length}`);
			if (v.length < (spec.min ?? 0))
				throw new ValidationError(path, `at least ${spec.min} entries required`);
			return v.map((x, i) => normalize(spec.item, x, `${path}[${i}]`));
		}
		case 'obj':
			return normalizeFields(spec.fields, v, path);
		case 'union': {
			const t = (v as Record<string, unknown> | null)?.[spec.tag];
			if (typeof t !== 'string' || !Object.hasOwn(spec.variants, t)) {
				throw new ValidationError(
					path ? `${path}.${spec.tag}` : spec.tag,
					`expected one of ${Object.keys(spec.variants)
						.map((s) => `"${s}"`)
						.join(', ')}`
				);
			}
			return normalizeFields(spec.variants[t], v, path, spec.tag);
		}
	}
}

function deepEqual(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

function compactFields(
	fields: Field[],
	v: Record<string, unknown>,
	tag?: string
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (tag) out[tag] = v[tag];
	for (const [key, spec, def] of fields) {
		const value = v[key];
		if (def !== undefined && deepEqual(value, def)) continue;
		out[key] = compact(spec, value);
	}
	return out;
}

/** Strip defaults and order keys canonically. Input must already be normalized. */
export function compact(spec: Spec, v: unknown): unknown {
	switch (spec.k) {
		case 'tuple':
			return (v as unknown[]).map((x, i) => compact(spec.items[i], x));
		case 'list':
			return (v as unknown[]).map((x) => compact(spec.item, x));
		case 'obj':
			return compactFields(spec.fields, v as Record<string, unknown>);
		case 'union': {
			const rec = v as Record<string, unknown>;
			return compactFields(spec.variants[rec[spec.tag] as string], rec, spec.tag);
		}
		default:
			return v;
	}
}
