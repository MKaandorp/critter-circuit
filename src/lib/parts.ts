/**
 * The three parts of a link: course, critter and brain. Each can be shown and
 * copied as readable text or as link code (its part of the link), and read back
 * from either of those or from a complete link.
 */
import {
	ValidationError,
	compactCreature,
	compactWorld,
	normalizeCreature,
	normalizeWorld,
	type CreatureDef,
	type WorldDef
} from '../../packages/challenges/index.ts';
import {
	decodeBrain,
	decodeCreature,
	decodeWorld,
	encodeBrain,
	encodeCreature,
	encodeWorld,
	compressedSizeOf,
	parseUrl
} from '../../packages/serialization/index.ts';
import { LIMITS } from '../../packages/shared/limits.ts';

export type PartKind = 'course' | 'critter' | 'brain';
export const PART_KINDS: PartKind[] = ['course', 'critter', 'brain'];

export interface Parts {
	course: WorldDef;
	critter: CreatureDef;
	brain: string;
}

/** The name of each part in the link format. */
const SEGMENT = { course: 'world', critter: 'creature', brain: 'brain' } as const;

/** JSON that puts everything that fits on one line on one line. */
export function formatJson(value: unknown, indent = ''): string {
	const line = JSON.stringify(value, null, 1)?.replace(/\n\s*/g, ' ') ?? 'null';
	if (typeof value !== 'object' || value === null || indent.length + line.length <= 68)
		return line.replace(/\[ /g, '[').replace(/ \]/g, ']');
	const inner = indent + '  ';
	if (Array.isArray(value))
		return `[\n${value.map((v) => inner + formatJson(v, inner)).join(',\n')}\n${indent}]`;
	const fields = Object.entries(value).map(
		([k, v]) => `${inner}${JSON.stringify(k)}: ${formatJson(v, inner)}`
	);
	return `{\n${fields.join(',\n')}\n${indent}}`;
}

/** Also shows the settings people are likely to change, even if they have their default value. */
export function readable<K extends PartKind>(kind: K, part: Parts[K]): string {
	if (kind === 'brain') return part as string;
	if (kind === 'critter') {
		const critter = part as CreatureDef;
		return formatJson({ ...(compactCreature(critter) as object), sensors: critter.sensors }) + '\n';
	}
	const course = part as WorldDef;
	const compact = compactWorld(course) as { sim?: object };
	const { friction, gaps, color } = course.ground;
	return (
		formatJson({
			gravity: course.gravity,
			sky: course.sky,
			...compact,
			sim: { duration: course.sim.duration, ...compact.sim },
			ground: { friction, color, gaps, ...(compact as { ground?: object }).ground },
			obstacles: (compact as { obstacles?: unknown[] }).obstacles ?? []
		}) + '\n'
	);
}

export function linkCode<K extends PartKind>(kind: K, part: Parts[K]): string {
	if (kind === 'course') return encodeWorld(part as WorldDef);
	if (kind === 'critter') return encodeCreature(part as CreatureDef);
	return encodeBrain(part as string);
}

function decodeAs<K extends PartKind>(kind: K, code: string): Parts[K] {
	if (kind === 'course') return decodeWorld(code) as Parts[K];
	if (kind === 'critter') return decodeCreature(code) as Parts[K];
	return decodeBrain(code) as Parts[K];
}

/** Code as it appears in a link: one long word. */
const looksLikeCode = (text: string) => /^[\w-]{12,}$/.test(text);
export const looksLikeLink = (text: string) => /^\S*#\/\d+\/\S+$/.test(text);
export const isEncoded = (text: string) => looksLikeLink(text.trim()) || looksLikeCode(text.trim());

/** Players see "bodies[0].size", not the internal name of the definition. */
function explain(e: unknown): Error {
	const message =
		e instanceof ValidationError ? e.detailed : e instanceof Error ? e.message : String(e);
	return new Error(message.replace(/^(world|creature)(\.|: )/, ''));
}

/** Reads a part from readable text, link code, or a complete link. */
export function readPart<K extends PartKind>(kind: K, input: string): Parts[K] {
	const text = input.trim();
	if (!text) throw new Error(`There is no ${kind} here yet.`);
	if (looksLikeLink(text)) {
		const code = parseUrl(text)[SEGMENT[kind]];
		if (!code) throw new Error(`That link has no ${kind}.`);
		return decodeAs(kind, code);
	}
	// Courses and critters are never a single word as text, so any word is code.
	if (looksLikeCode(text) || (kind !== 'brain' && /^[\w-]+$/.test(text))) {
		try {
			return decodeAs(kind, text);
		} catch (e) {
			for (const other of PART_KINDS)
				if (other !== kind && other !== 'brain' && canDecode(other, text))
					throw new Error(`That is the code of a ${other}, not of a ${kind}.`, { cause: e });
			throw new Error(`That is not the complete code of a ${kind}.`, { cause: e });
		}
	}
	if (kind === 'brain') return input as Parts[K];

	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (e) {
		throw new Error(`This is not valid JSON: ${(e as Error).message}`, { cause: e });
	}
	const isCritter = typeof value === 'object' && value !== null && 'bodies' in value;
	if (kind === 'course' && isCritter) throw new Error('That is a critter, not a course.');
	if (kind === 'critter' && !isCritter && typeof value === 'object' && value !== null)
		if ('obstacles' in value || 'ground' in value)
			throw new Error('That is a course, not a critter.');
	try {
		const part = kind === 'course' ? normalizeWorld(value) : normalizeCreature(value);
		const bytes = compressedSizeOf(linkCode(kind, part as Parts[K]));
		const limit = LIMITS.compressed[SEGMENT[kind]];
		if (bytes > limit)
			throw new Error(`This ${kind} is too big for a link: ${bytes} of ${limit} bytes.`);
		return part as Parts[K];
	} catch (e) {
		throw explain(e);
	}
}

function canDecode(kind: PartKind, code: string): boolean {
	try {
		decodeAs(kind, code);
		return true;
	} catch {
		return false;
	}
}
