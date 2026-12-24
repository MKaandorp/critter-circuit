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

const flatQuadruped = () => ({ world: worldPreset('flat'), creature: creaturePreset('quadruped') });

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
		const a = normalizeWorld({ seed: 5, sky: '#ABCDEF', gravity: 9.81 });
		const b = normalizeWorld({ gravity: 9.81, sky: '#abcdef', seed: 5 });
		expect(canonicalWorld(a)).toBe(canonicalWorld(b));
		expect(canonicalWorld(a)).toBe('{"seed":5,"sky":"#abcdef"}');
		expect(encodeWorld(a)).toBe(encodeWorld(b));
	});
});

describe('brain serialization', () => {
	it('round-trips source text including unicode', () => {
		const src = 'function think(s) { /* ü 🦎 */ return [Math.sin(s.t)]; }\n';
		expect(decodeBrain(encodeBrain(src))).toBe(src);
		const url = encodeSolution(flatQuadruped(), src);
		expect(extractBrain(url)).toBe(src);
	});

	it('replaces and removes the brain without touching challenge segments', () => {
		const challenge = encodeChallenge(flatQuadruped(), 'https://example.com/');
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
		const base = encodeChallenge(flatQuadruped());
		const other = encodeChallenge({
			world: worldPreset('uphill'),
			creature: creaturePreset('quadruped')
		});
		const swapped = replaceSegment(base, 'world', parseUrl(other).world);
		expect(decodeUrl(swapped).world).toEqual(worldPreset('uphill'));
		expect(parseUrl(swapped).creature).toBe(parseUrl(base).creature);
	});
});

describe('challenge identity', () => {
	it('ignores the site and the brain', () => {
		const a = encodeChallenge(flatQuadruped(), 'https://a.example/');
		const b = encodeSolution(
			flatQuadruped(),
			'function think(){return []}',
			'http://localhost:5173/'
		);
		expect(sameChallenge(a, b)).toBe(true);
	});

	it('detects any change to world or creature', () => {
		const c1 = flatQuadruped();
		const c2 = flatQuadruped();
		c2.creature.bodies[0].mass = 0.61;
		expect(challengeId(c1)).not.toBe(challengeId(c2));
		const c3 = flatQuadruped();
		c3.world.seed = 2;
		expect(challengeId(c1)).not.toBe(challengeId(c3));
	});
});

describe('URL compatibility', () => {
	// A real link. If this fails, links people already shared are broken: once the
	// format is released, bump the version instead of updating the score.
	it('keeps decoding and scoring a frozen version-1 URL', async () => {
		const frozen =
			'#/1/lY_BboMwEET_ZXp1LNuhpPhXIg7ELBCVYgs7UlLEv3cdVSSnSDmstJqdeZpdEIla2INAP_vLxOsC50c_w-KjqUg5hVXAn2Jq3EgR9rgg3QLxPbomJZohcFWwWhpeNGwlmHCZEuy-XMXDnSjE7GWr2iyFQEshDbBKcomBzv3AspKKL1uR7tBUruAiGy2MTer8_PMPNPJLYKSpz6T9M0eXLzknf2VE8PkxXQnFT-y0VJ-1QDz_suNYGFYLHl2_zr0b2xkO3JPqEWP_PWekqdcsf99y8bZ0ruuw_gE/xVbrbpswFH4X76-LwFwS8SpVNJlgireAmSFSsijvvu-4hAYa1lRphSJZtsM538U-tk8sM7lWLUufT6yWlWIp64xtDeOsLWVD48wcaKT_YvDse2HCfS8QaMR6w1klW0T7XsJZYyiPz_HDH1uzMxbhP4piLeMtO_MBodj97Er9Ul6BbGXT7nfqGsgPCegKIhwgvCDkT2gD1ybxGC4Lk2wC15a6_gBNxBM4TEzwRBjfBMzFSo4A7Zfpu0ee_UJ5d6jLHlw9EvaZ5QPeY_oGwHvXL3tw_a4V3iPw0QUcCZzVh7lfRtfda7F3R4cE3BfCeSuVUjcYN9KqugMMEpV6l7M04ExiYtgtfvTmpTzoS-k7hhCTPkXgV8kDS6mDQ-XPHggRJDVKId8avU4XRa1IToBvclk1oEPaYrJnluLvWtHEhSOY9RzFhGOw-oBjDH2OI3UuHLGOtzkKb8wy-g9LO2sk0k-NXMRHO_URxHqKyD71cRkbUftzNiKH4zhs_qU2JDhOjERoTxK34pjkcjsSp8yclasbVi7i5LstCWY9R-R85-S3GolErapbPIZYemJb5Bc84gmnRw_OVRyheDodnY2FNdVrtaz7x0-u6RN3v-GWoAhJSlNx3pw5U8f-xTVkuFQb4nGvuFvKd9KszPXeHfeYJudmQ25HbM7_AA';
		const challenge = decodeUrl(frozen);
		// Its names are gone, and it is passed on as the current version.
		expect(JSON.stringify(challenge.creature)).not.toContain('name');
		const current = encodeChallenge(challenge, '');
		expect(current.startsWith('#/2/')).toBe(true);
		expect(sameChallenge(current, frozen)).toBe(true);
		const brain =
			'function think(s){var o=[];for(var i=0;i<8;i++)o.push(Math.sin(s.t*6+i));return o}';
		expect((await evaluateBrain(challenge, brain)).score).toBe(-0.4202066675892899);
	});

	it('accepts bare fragments and trailing slashes', () => {
		const url = encodeChallenge(flatQuadruped(), '');
		expect(url.startsWith('#/2/')).toBe(true);
		expect(decodeUrl(url)).toMatchObject(flatQuadruped());
		expect(decodeUrl(url.slice(1))).toMatchObject(flatQuadruped());
		expect(decodeUrl(url + '/')).toMatchObject(flatQuadruped());
	});
});

describe('malformed input', () => {
	const good = parseUrl(encodeChallenge(flatQuadruped()));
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
			/world: unknown property \(allowed: gravity/
		);
	});

	it('never repeats text from a link in an error message', () => {
		const MARK = 'IGNORE-ALL';
		const segment = (text: string) => base64UrlEncode(deflateSync(new TextEncoder().encode(text)));
		const creature = JSON.parse(JSON.stringify(creaturePreset('quadruped'))) as object;
		const values = [`"${MARK}"`, `["${MARK}"]`, `{"${MARK}":"${MARK}"}`, `{"type":"${MARK}"}`];
		const messages: string[] = [];
		const attempt = (url: string) => {
			try {
				decodeUrl(url);
			} catch (e) {
				messages.push((e as Error).message);
			}
		};
		// Every value in both definitions, replaced by text in all kinds of places.
		const variants = (def: unknown): string[] => {
			const found: string[] = [];
			const visit = (node: unknown, rebuild: (json: string) => string) => {
				for (const v of values) found.push(rebuild(v));
				if (typeof node !== 'object' || node === null) return;
				for (const [key, child] of Object.entries(node))
					visit(child, (json) => {
						const copy = structuredClone(node) as Record<string, unknown>;
						copy[key] = '@@';
						return rebuild(JSON.stringify(copy).replace('"@@"', () => json));
					});
			};
			visit(def, (json) => json);
			return found;
		};
		for (const w of variants(
			normalizeWorld({ obstacles: [{ type: 'steps', x: 1, count: 2, depth: 1, height: 1 }] })
		))
			attempt(`#/2/${segment(w)}/${good.creature}`);
		for (const c of variants(creature)) attempt(`#/2/${good.world}/${segment(c)}`);
		for (const text of [MARK, `{"a":${MARK}}`]) attempt(`#/2/${segment(text)}/${good.creature}`);
		attempt(`#${MARK}/${good.world}`);
		attempt(`#/${MARK}/${good.world}/${good.creature}`);
		expect(messages.length).toBeGreaterThan(1000);
		expect(messages.filter((m) => m.includes(MARK))).toEqual([]);
	});

	it('ignores names, so that they are not passed on', () => {
		const def = JSON.parse(JSON.stringify(creaturePreset('biped'))) as Record<string, object[]>;
		for (const part of [...def.bodies, ...def.joints]) Object.assign(part, { name: 'IGNORE-ALL' });
		const segment = base64UrlEncode(deflateSync(new TextEncoder().encode(JSON.stringify(def))));
		for (const version of [1, 2])
			expect(decodeUrl(`#/${version}/${good.world}/${segment}`).creature).toEqual(
				creaturePreset('biped')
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
