import { expect, test, type Page } from '@playwright/test';
import { creaturePreset, worldPreset } from '../packages/challenges/index.ts';
import { decodeUrl, encodeChallenge, encodeSolution } from '../packages/serialization/index.ts';
import { evaluateBrain } from '../packages/simulation/index.ts';

const SINE =
	'function think(s) { var o = []; for (var i = 0; i < 8; i++) o.push(Math.sin(s.t * 6 + i)); return o; }\n';

async function browserScore(page: Page): Promise<number> {
	const el = page.getByTestId('score');
	await expect(el).toHaveAttribute('data-score', /\d/, { timeout: 60_000 });
	return Number(await el.getAttribute('data-score'));
}

async function nodeScore(url: string): Promise<number> {
	const d = decodeUrl(url);
	return (await evaluateBrain(d, d.brain!)).score;
}

function hashOf(url: string) {
	return url.slice(url.indexOf('#'));
}

test.describe('browser and Node.js produce identical results', () => {
	const cases: [string, string, string][] = [
		['flat', 'pebble', SINE],
		['uphill', 'tripod', SINE.replace('8', '6')],
		['course', 'noodle', SINE.replace('8', '5')]
	];
	for (const [w, c, brain] of cases) {
		test(`${w} / ${c}`, async ({ page }) => {
			const url = encodeSolution({ world: worldPreset(w), creature: creaturePreset(c) }, brain, '');
			await page.goto('/' + hashOf(url));
			const b = await browserScore(page);
			const n = await nodeScore(url);
			// Bit-identical, not just close.
			expect(b).toBe(n);
		});
	}
});

test('loads the default challenge and shows a 3D viewport', async ({ page }) => {
	await page.goto('/');
	await browserScore(page);
	await expect(page.locator('canvas')).toBeVisible();
	expect(page.url()).toMatch(/#\/1\/[\w-]+\/[\w-]+\/[\w-]+$/);
	await expect(page.getByTestId('size-meter')).toContainText('brain');
});

test('editing and running a brain updates the score and the shareable URL', async ({ page }) => {
	const url = encodeChallenge(
		{ world: worldPreset('flat'), creature: creaturePreset('pebble') },
		''
	);
	await page.goto('/' + hashOf(url));
	await browserScore(page);
	await page.getByTestId('brain-editor').fill(SINE);
	await page.getByTestId('run').click();
	await expect
		.poll(() => page.url(), { timeout: 10_000 })
		.toContain(hashOf(encodeSolution(decodeUrl(url), SINE, '')));
	// The URL updates while the simulation is still running and the previous score
	// is still shown. "Run again" means the result belongs to the current brain.
	await expect(page.getByTestId('run')).toHaveText('Run again', { timeout: 60_000 });
	const score = await browserScore(page);
	expect(score).toBe(await nodeScore(page.url()));

	// Opening the shared solution in a fresh page reproduces the simulation.
	const shared = page.url();
	const fresh = await page.context().newPage();
	await fresh.goto(shared);
	expect(await browserScore(fresh)).toBe(score);
});

test('shows brain errors', async ({ page }) => {
	const url = encodeSolution(
		{ world: worldPreset('flat'), creature: creaturePreset('pebble') },
		'function think( {',
		''
	);
	await page.goto('/' + hashOf(url));
	await expect(page.getByTestId('brain-error')).toContainText('SyntaxError', { timeout: 60_000 });
});

test('explains malformed URLs', async ({ page }) => {
	await page.goto('/#/1/notvalid/alsonot');
	await expect(page.getByRole('alert')).toContainText('segment');
});

test('races a ghost solution on the same challenge', async ({ page }) => {
	const challenge = { world: worldPreset('flat'), creature: creaturePreset('pebble') };
	await page.goto('/' + hashOf(encodeSolution(challenge, SINE, '')));
	await browserScore(page);
	const ghostBrain = SINE.replace('s.t * 6', 's.t * 4');
	const ghostUrl = encodeSolution(challenge, ghostBrain, 'https://elsewhere.example/');
	await page.getByRole('button', { name: 'Race' }).click();
	await page.getByLabel('Solution URL to race').fill(ghostUrl);
	await page.getByRole('button', { name: 'Race', exact: true }).last().click();
	const expected = (await nodeScore(ghostUrl)).toFixed(2);
	await expect(page.locator('.versus .g')).toContainText(expected, { timeout: 60_000 });
});
