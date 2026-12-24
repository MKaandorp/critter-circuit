import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { creaturePreset, worldPreset } from '../../packages/challenges/index.ts';
import { createEvaluator } from '../../packages/simulation/index.ts';
import { DEFAULT_BRAIN, RUNNING_BRAIN } from '../../src/lib/default-brain.ts';
import { cleanBrain } from './clean-brain.ts';

const example = (file: string) =>
	readFileSync(join(import.meta.dirname, '../../examples/brains', file), 'utf8');

describe('cleanBrain', () => {
	it('keeps brains working exactly as before', async () => {
		const ev = await createEvaluator({
			world: worldPreset('flat'),
			creature: creaturePreset('quadruped')
		});
		const brains = [
			DEFAULT_BRAIN,
			RUNNING_BRAIN,
			example('feedback.js'),
			example('periodic.js'),
			example('stationary.js'),
			// Division, regular expressions, templates, objects by key, classes and destructuring.
			`const gains = { hip: 0.8, 'knee': 0.4 }, half = 4 / 2 / 1;
			class Leg { constructor(phase) { this.phase = phase; } get offset() { return this.phase / half; } }
			let legs;
			function init({ actuators }) { legs = actuators.map((_, i) => new Leg(i)); }
			const think = ({ t: time, g: [pitch] }) => legs.map((leg, i) => {
				const key = i % 2 ? 'knee' : "hip";
				if (/[/"']x/.test(\`\${key}\${\`\${i}\`}\`)) return 0;
				return gains[key] * Math.sin(time * 6 + leg.offset) - pitch / 2;
			});`
		];
		for (const brain of brains) {
			const [before, after] = [await ev.evaluate(brain), await ev.evaluate(cleanBrain(brain))];
			expect(before.status).toBe('ok');
			expect(after.status).toBe('ok');
			expect(after.score).toBe(before.score);
		}
		ev.dispose();
	});

	it('removes every kind of text', () => {
		const M = 'MARK';
		const cases = [
			`// ${M}`,
			`/* ${M}`,
			`/* a\n${M} */ var x`,
			`'${M}'`,
			`"please ${M} now"`,
			`'unfinished ${M}`,
			`'a\\\n${M}'`,
			`\`${M} \${ ${M} + \`\${'${M}'} ${M}\` } ${M}\``,
			`\`unfinished ${M}`,
			`\`\${ {a: ${M}} } ${M}`,
			`/${M} [/] ${M}/g`,
			`a / ${M} / b`,
			`) / ${M} ${M} /`,
			`var ${M}_ignore = {${M}: 1, "${M} x": 2}; x.${M}; x['${M}']`,
			`${M}: for(;;) break ${M}`,
			`#${M} @${M} \\u0041${M} é${M} ${M}é`,
			`<!-- ${M}`,
			`1${M} 0x1${M} 1e5${M}`,
			`\u2028${M}\u0000${M}`
		];
		for (const text of cases) expect(cleanBrain(text), text).not.toContain(M);
	});

	it('only prints known words, whatever the input', () => {
		// Pieces that confuse tokenizers, in random order.
		const pieces = [
			'`',
			'${',
			'}',
			'{',
			'/',
			'*/',
			'/*',
			'//',
			'\n',
			'"',
			"'",
			'\\',
			'[',
			']',
			')',
			'(',
			' ',
			'return',
			'=',
			'1',
			'MARK',
			'sin',
			'<!--',
			'é'
		];
		let seed = 1;
		const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
		for (let i = 0; i < 20_000; i++) {
			const text = Array.from({ length: 3 + next(14) }, () => pieces[next(pieces.length)]).join('');
			const cleaned = cleanBrain(text);
			if (cleaned.includes('MARK') || cleaned.includes('é')) expect.fail(JSON.stringify(text));
		}
		expect(cleanBrain('sin')).toBe('sin\n');
	});
});
