import { evaluateBrain } from '../simulation/index.ts';
import { describe, expect, it } from 'vitest';
import { deflateSync } from 'fflate';
import {
	CREATURES,
	WORLDS,
	canonicalWorld,
	compactWorld,
	creaturePreset,
	worldPreset,
	normalizeWorld
} from '../challenges/index.ts';
import {
	UrlError,
	base64UrlDecode,
	base64UrlEncode,
	challengeId,
	decodeBrain,
	decodeUrl,
	encodeBrain,
	encodeChallenge,
	encodeSolution,
	encodeWorld,
	extractBrain,
	parseUrl,
	removeBrain,
	replaceBrain,
	replaceSegment,
	sameChallenge,
	sizeReport
} from './index.ts';
import { LIMITS } from '../shared/limits.ts';

const flatPebble = () => ({ world: worldPreset('flat'), creature: creaturePreset('pebble') });

describe('base64url', () => {
	it('round-trips every length without padding', () => {
		for (let n = 0; n < 40; n++) {
			const bytes = new Uint8Array(n).map((_, i) => (i * 97 + n) & 255);
			const s = base64UrlEncode(bytes);
			expect(s).not.toMatch(/[=+/]/);
			expect(Array.from(base64UrlDecode(s))).toEqual(Array.from(bytes));
		}
	});
});

describe('challenge serialization', () => {
	it('round-trips all built-in challenges', () => {
		for (const w of WORLDS) {
			for (const c of CREATURES) {
				const url = encodeChallenge({ world: w.def, creature: c.def });
				const d = decodeUrl(url);
				expect(d.world).toEqual(w.def);
				expect(d.creature).toEqual(c.def);
				expect(d.brain).toBeUndefined();
				// Re-encoding is canonical and stable.
				expect(encodeChallenge(d)).toBe(url);
			}
		}
	});

	it('keeps built-in challenges within the compressed budgets', () => {
		for (const w of WORLDS) {
			for (const c of CREATURES) {
				const r = sizeReport(encodeChallenge({ world: w.def, creature: c.def }));
				expect(r.withinLimits).toBe(true);
			}
		}
	});

	it('omits default values and orders keys canonically', () => {
		expect(compactWorld(normalizeWorld({}))).toEqual({});
		const a = normalizeWorld({ seed: 5, name: 'X', gravity: 9.81 });
		const b = normalizeWorld({ gravity: 9.81, name: 'X', seed: 5 });
		expect(canonicalWorld(a)).toBe(canonicalWorld(b));
		expect(canonicalWorld(a)).toBe('{"name":"X","seed":5}');
		expect(encodeWorld(a)).toBe(encodeWorld(b));
	});
});

describe('brain serialization', () => {
	it('round-trips source text including unicode', () => {
		const src = 'function think(s) { /* ü 🦎 */ return [Math.sin(s.t)]; }\n';
		expect(decodeBrain(encodeBrain(src))).toBe(src);
		const url = encodeSolution(flatPebble(), src);
		expect(extractBrain(url)).toBe(src);
	});

	it('replaces and removes the brain without touching challenge segments', () => {
		const challenge = encodeChallenge(flatPebble(), 'https://example.com/');
		const a = replaceBrain(challenge, 'function think(){return [1]}');
		const b = replaceBrain(a, 'function think(){return [-1]}');
		const pa = parseUrl(a);
		const pb = parseUrl(b);
		expect(pa.world).toBe(pb.world);
		expect(pa.creature).toBe(pb.creature);
		expect(pa.brain).not.toBe(pb.brain);
		expect(removeBrain(b)).toBe(challenge);
		expect(sameChallenge(a, b)).toBe(true);
	});

	it('allows each segment to be replaced independently', () => {
		const base = encodeChallenge(flatPebble());
		const other = encodeChallenge({
			world: worldPreset('uphill'),
			creature: creaturePreset('pebble')
		});
		const swapped = replaceSegment(base, 'world', parseUrl(other).world);
		expect(decodeUrl(swapped).world.name).toBe('Uphill Sprint');
		expect(parseUrl(swapped).creature).toBe(parseUrl(base).creature);
	});
});

describe('challenge identity', () => {
	it('ignores the site and the brain', () => {
		const a = encodeChallenge(flatPebble(), 'https://a.example/');
		const b = encodeSolution(flatPebble(), 'function think(){return []}', 'http://localhost:5173/');
		expect(sameChallenge(a, b)).toBe(true);
	});

	it('detects any change to world or creature', () => {
		const c1 = flatPebble();
		const c2 = flatPebble();
		c2.creature.bodies[0].mass = 0.61;
		expect(challengeId(c1)).not.toBe(challengeId(c2));
		const c3 = flatPebble();
		c3.world.seed = 2;
		expect(challengeId(c1)).not.toBe(challengeId(c3));
	});
});

describe('URL compatibility', () => {
	// A real link from before the acc/load sensors and course walls existed. If
	// this fails, links people already shared are broken: bump the version instead.
	it('keeps decoding and scoring a frozen version-1 URL', async () => {
		const frozen =
			'#/1/bY9BDoIwEEWvYr7bhhQhIN16AA9gXNQygBEoaUsiIdzdISHowt3kz5uXPzN63REUrg8ftGnpcLGj8wQBT1RC5QK1s2PP4wxjW-sYPuqCpJFYBOx256FuM8I0rDJvdAjkWPKWUHF04iGGKgQbxj5AJdkivnSgwa8so3JHUoGShtBAyYhLNPSsG45lJHmzF6lyXZiUi-y2odWhsq7bhKfoLNBSX6-m5NcTZ388d_77Na1JmRlTVVg-/xVbZbqMwFP0Xz6uLwCyJ-Ip5r6KRCaZ4JmDGECmZKv8-57qEBhraVGmFkCwv3HsWr8-slpViKfupsmynGGeZybVqWfo4DHXGtgYjbSkbamfmQC39D41H3wsT7nuBQCHWG84q2SLa9xLOGkN5fI4PA1uzMxbhP4piLeMtO_EBodj96kr9VF6AbGXT7h2hAcgPCegCIhwgvCDkDygDVybxGC4Lk2wC15a6_gBNxBM4dEzwRBhfBczFSo4A7Zfpu0We_UJ5N6jL7pw9EvaZ6QPeffoGwFvnL7tz_i4V3iLw3gkcCZzVh77fRtfdy2bvjg4JuE-E87pVSt2g3Uir6g4wSFTqXc7SgDOJjmG1-NGrl_Kgz1vfMYSY9CECv0oeWEoVHCp_90CIIKlRCvnWqHW6KGpFcgL8k8uqAR3SFpM9sxT_1Io6zhzBrOcoJhyD1QccY-hzHKly5oh5vM5ReGOW0Tss7ayRSD81chEf7dRHEOspIvvUx2VsxN6fsxE5HMdh8S-1IMFxYiRCe5K4Fcckl1uROGXmrFxdsXIRJ98sSTDrOSLnGye_1UgkalXd4jHE0me2RX7BI55wevTgXMURiqfT0dlYWFO97JZ1__jJNf3i7jfcEhQhSWkqTpsTZ-rYv7iGDOfdhnjcK-6W8p00K3O9d8c9usm52ZDrEZvTfw';
		const challenge = decodeUrl(frozen);
		expect(challengeId(challenge)).toBe('5ab82e640fb9e332');
		expect(encodeChallenge(challenge, '')).toBe(frozen);
		const brain =
			'function think(s){var o=[];for(var i=0;i<8;i++)o.push(Math.sin(s.t*6+i));return o}';
		expect((await evaluateBrain(challenge, brain)).score).toBe(0.7062599318368095);
	});

	it('accepts bare fragments and trailing slashes', () => {
		const url = encodeChallenge(flatPebble(), '');
		expect(url.startsWith('#/1/')).toBe(true);
		expect(decodeUrl(url).creature.name).toBe('Pebble');
		expect(decodeUrl(url.slice(1)).creature.name).toBe('Pebble');
		expect(decodeUrl(url + '/').creature.name).toBe('Pebble');
	});
});

describe('malformed input', () => {
	const good = parseUrl(encodeChallenge(flatPebble()));
	const cases: [string, string, RegExp][] = [
		['empty', '', /empty URL/],
		['no fragment', 'https://example.com/', /no "#" fragment/],
		['bad version', 'https://x/#/9/a/b', /unsupported format version 9/],
		['missing version', 'https://x/#/abc/def', /missing format version/],
		['truncated', `https://x/#/1/${good.world}`, /at least 3 segments/],
		['too many', `https://x/#/1/${good.world}/${good.creature}/AA/BB`, /at most 4/],
		['bad characters', `https://x/#/1/${good.world}/ab$c`, /creature segment: invalid character/],
		['not deflate', `https://x/#/1/${good.world}/AAAAAAAA`, /creature segment/],
		[
			'truncated base64',
			`https://x/#/1/${good.world}/${good.creature.slice(0, -7)}`,
			/creature segment/
		]
	];
	for (const [name, url, re] of cases) {
		it(`rejects ${name}`, () => {
			expect(() => decodeUrl(url)).toThrow(UrlError);
			expect(() => decodeUrl(url)).toThrow(re);
		});
	}

	it('rejects invalid JSON and invalid definitions with paths', () => {
		const notJson = base64UrlEncode(deflateSync(new TextEncoder().encode('{nope')));
		expect(() => decodeUrl(`#/1/${notJson}/${good.creature}`)).toThrow(
			/world segment does not contain valid JSON/
		);
		const badDef = base64UrlEncode(deflateSync(new TextEncoder().encode('{"gravity":"lots"}')));
		expect(() => decodeUrl(`#/1/${badDef}/${good.creature}`)).toThrow(
			/world\.gravity: expected a finite number/
		);
		const unknown = base64UrlEncode(deflateSync(new TextEncoder().encode('{"gravvity":3}')));
		expect(() => decodeUrl(`#/1/${unknown}/${good.creature}`)).toThrow(
			/unknown property "gravvity"/
		);
	});

	it('rejects decompression bombs and oversized segments', () => {
		const bomb = base64UrlEncode(
			deflateSync(new Uint8Array(LIMITS.decompressed.world + 10).fill(32), { level: 9 })
		);
		expect(() => decodeUrl(`#/1/${bomb}/${good.creature}`)).toThrow(/decompressed size exceeds/);
		const random = new Uint8Array(LIMITS.compressed.brain + 100).map((_, i) => (i * 7919) & 255);
		const big = base64UrlEncode(random);
		expect(() => decodeUrl(`#/1/${good.world}/${good.creature}/${big}`)).toThrow(/brain segment/);
	});
});
