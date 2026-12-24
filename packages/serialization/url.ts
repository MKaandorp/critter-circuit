/**
 * URL format (version 2):
 *
 *   Challenge: <site>#/2/WORLD/CREATURE
 *   Solution:  <site>#/2/WORLD/CREATURE/BRAIN
 *
 * Each segment is independently serialized (canonical JSON for world and
 * creature, raw UTF-8 source for the brain), compressed with raw DEFLATE and
 * encoded as unpadded Base64URL. Segments can be swapped independently.
 *
 * Version 1 is the same, except that bodies and joints had names, which are
 * ignored. Links come from strangers and are read by AI agents, so apart from
 * the brain nothing that is decoded, and no error message, contains their text.
 */

import { FORMAT_VERSION, LIMITS } from '../shared/limits.ts';
import { hash64 } from '../shared/math.ts';
import {
	ValidationError,
	canonicalCreature,
	canonicalWorld,
	normalizeCreature,
	normalizeWorld,
	type Challenge,
	type CreatureDef,
	type WorldDef
} from '../challenges/index.ts';
import { SegmentError, compressedSizeOf, decodeSegment, encodeSegment } from './codec.ts';

/** The oldest version that can still be read. */
const OLDEST_VERSION = 1;

export const DEFAULT_SITE = 'https://mkaandorp.github.io/critter-circuit/';

export class UrlError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'UrlError';
	}
}

export interface UrlSegments {
	/** Everything before '#', e.g. "https://example.com/". May be empty. */
	base: string;
	version: number;
	world: string;
	creature: string;
	brain?: string;
}

export interface DecodedUrl extends Challenge {
	brain?: string;
	segments: UrlSegments;
}

export type SegmentName = 'world' | 'creature' | 'brain';

export interface SegmentSize {
	name: SegmentName;
	bytes: number;
	limit: number;
	remaining: number;
	chars: number;
}

export interface UrlSizeReport {
	segments: SegmentSize[];
	urlLength: number;
	withinLimits: boolean;
}

// ------------------------------------------------------------- segments

export function encodeWorld(world: WorldDef): string {
	return encodeSegment(canonicalWorld(world)).segment;
}

export function encodeCreature(creature: CreatureDef): string {
	return encodeSegment(canonicalCreature(creature)).segment;
}

export function encodeBrain(source: string): string {
	return encodeSegment(source).segment;
}

function segmentError(name: SegmentName, e: unknown): never {
	if (e instanceof SegmentError) throw new UrlError(`${name} segment: ${e.message}`);
	if (e instanceof ValidationError)
		throw new UrlError(`${name} segment is not a valid ${name} definition: ${e.message}`);
	if (e instanceof SyntaxError) throw new UrlError(`${name} segment does not contain valid JSON`);
	throw e;
}

export function decodeWorld(segment: string): WorldDef {
	try {
		const text = decodeSegment(segment, LIMITS.compressed.world, LIMITS.decompressed.world);
		return normalizeWorld(JSON.parse(text));
	} catch (e) {
		segmentError('world', e);
	}
}

export function decodeCreature(segment: string): CreatureDef {
	try {
		const text = decodeSegment(segment, LIMITS.compressed.creature, LIMITS.decompressed.creature);
		return normalizeCreature(JSON.parse(text));
	} catch (e) {
		segmentError('creature', e);
	}
}

export function decodeBrain(segment: string): string {
	try {
		return decodeSegment(segment, LIMITS.compressed.brain, LIMITS.decompressed.brain);
	} catch (e) {
		segmentError('brain', e);
	}
}

// ------------------------------------------------------------------ URLs

/** Split a URL (or a bare "#/2/..." fragment) into its raw segments without decoding them. */
export function parseUrl(url: string): UrlSegments {
	const text = url.trim();
	if (!text) throw new UrlError('empty URL');
	const hashAt = text.indexOf('#');
	let base = '';
	let fragment: string;
	if (hashAt >= 0) {
		base = text.slice(0, hashAt);
		fragment = text.slice(hashAt + 1);
	} else if (/^\/\d+\//.test(text)) {
		fragment = text;
	} else {
		throw new UrlError(
			'URL has no "#" fragment. Expected something like https://site/#/2/WORLD/CREATURE[/BRAIN]'
		);
	}
	if (!fragment.startsWith('/')) {
		throw new UrlError('fragment must start with "/"');
	}
	const parts = fragment.slice(1).split('/');
	while (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
	const version = Number(parts[0]);
	if (!/^\d+$/.test(parts[0] ?? ''))
		throw new UrlError('missing format version segment (expected "#/2/...")');
	if (version < OLDEST_VERSION || version > FORMAT_VERSION) {
		throw new UrlError(
			`unsupported format version ${version}; this build understands versions ${OLDEST_VERSION} to ${FORMAT_VERSION}`
		);
	}
	if (parts.length < 3) {
		throw new UrlError(
			`expected at least 3 segments (version/world/creature), got ${parts.length}. The URL may be truncated.`
		);
	}
	if (parts.length > 4) throw new UrlError(`expected at most 4 segments, got ${parts.length}`);
	const seg: UrlSegments = { base, version, world: parts[1], creature: parts[2] };
	if (parts.length === 4) seg.brain = parts[3];
	return seg;
}

export function formatUrl(seg: UrlSegments): string {
	const parts = [String(seg.version), seg.world, seg.creature];
	if (seg.brain) parts.push(seg.brain);
	return `${seg.base}#/${parts.join('/')}`;
}

export function decodeUrl(url: string): DecodedUrl {
	const segments = parseUrl(url);
	const out: DecodedUrl = {
		world: decodeWorld(segments.world),
		creature: decodeCreature(segments.creature),
		segments
	};
	if (segments.brain) out.brain = decodeBrain(segments.brain);
	return out;
}

export function decodeChallenge(url: string): Challenge {
	const d = decodeUrl(url);
	return { world: d.world, creature: d.creature };
}

export function encodeChallenge(challenge: Challenge, base = DEFAULT_SITE): string {
	return formatUrl({
		base,
		version: FORMAT_VERSION,
		world: encodeWorld(challenge.world),
		creature: encodeCreature(challenge.creature)
	});
}

export function encodeSolution(challenge: Challenge, brain: string, base = DEFAULT_SITE): string {
	return formatUrl({
		base,
		version: FORMAT_VERSION,
		world: encodeWorld(challenge.world),
		creature: encodeCreature(challenge.creature),
		brain: encodeBrain(brain)
	});
}

export function extractBrain(url: string): string {
	const seg = parseUrl(url);
	if (!seg.brain) throw new UrlError('this is a challenge URL without a brain segment');
	return decodeBrain(seg.brain);
}

export function removeBrain(url: string): string {
	const seg = parseUrl(url);
	return formatUrl({ ...seg, brain: undefined });
}

/** Replace (or add) the brain while keeping the challenge segments byte-for-byte. */
export function replaceBrain(url: string, brain: string): string {
	const seg = parseUrl(url);
	return formatUrl({ ...seg, brain: encodeBrain(brain) });
}

export function replaceSegment(url: string, name: SegmentName, segment: string): string {
	const seg = parseUrl(url);
	return formatUrl({ ...seg, [name]: segment });
}

/** Stable identity of a challenge, independent of how its segments were compressed. */
export function challengeId(challenge: Challenge): string {
	return hash64(`${canonicalWorld(challenge.world)}\n${canonicalCreature(challenge.creature)}`);
}

export function sameChallenge(a: string | Challenge, b: string | Challenge): boolean {
	const ca = typeof a === 'string' ? decodeChallenge(a) : a;
	const cb = typeof b === 'string' ? decodeChallenge(b) : b;
	return challengeId(ca) === challengeId(cb);
}

export function sizeReport(url: string): UrlSizeReport {
	const seg = parseUrl(url);
	const segments: SegmentSize[] = (['world', 'creature', 'brain'] as const)
		.filter((n) => seg[n] !== undefined)
		.map((name) => {
			const s = seg[name] as string;
			const bytes = compressedSizeOf(s);
			const limit = LIMITS.compressed[name];
			return { name, bytes, limit, remaining: limit - bytes, chars: s.length };
		});
	return {
		segments,
		urlLength: url.trim().length,
		withinLimits: segments.every((s) => s.remaining >= 0)
	};
}

/** Size of a brain source once compressed, without building a URL. */
export function brainSize(source: string): SegmentSize {
	const { segment, bytes } = encodeSegment(source);
	const limit = LIMITS.compressed.brain;
	return { name: 'brain', bytes, limit, remaining: limit - bytes, chars: segment.length };
}
