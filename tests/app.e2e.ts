import { expect, test, type Page } from '@playwright/test';
import { creaturePreset, normalizeWorld, worldPreset } from '../packages/challenges/index.ts';
import { critterIdentity } from '../packages/identity/index.ts';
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
		['flat', 'quadruped', SINE],
		['uphill', 'tripod', SINE.replace('8', '6')],
		['course', 'snake', SINE.replace('8', '5')],
		[
			'course',
			'biped',
			'function think(s) { var p = Math.sin(s.t * 9) + s.acc[0] * 0.02, q = s.load[0] > 10 ? 0.6 : -0.4; return [p, q, -p, p, q, -p, s.acc[1] * 0.03]; }'
		]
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
		{ world: worldPreset('flat'), creature: creaturePreset('quadruped') },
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
	await expect(page.getByTestId('critter-name')).toHaveText(
		critterIdentity(creaturePreset('quadruped'), SINE).title
	);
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
		{ world: worldPreset('flat'), creature: creaturePreset('quadruped') },
		'function think( {',
		''
	);
	await page.goto('/' + hashOf(url));
	await expect(page.getByTestId('brain-error')).toContainText('SyntaxError', { timeout: 60_000 });
});

test('gives AI assistants everything they need to compete', async ({ page, request }) => {
	// Without JavaScript, as an assistant fetching the page would see it.
	const html = await (await request.get('/')).text();
	expect(html).toContain('critter-circuit/llms.txt');

	await page.goto('/');
	await browserScore(page);
	await expect(page.locator('#boot')).toHaveCount(0);
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.getByTestId('copy-prompt').click();
	await expect(page.getByText('Prompt copied')).toBeVisible();
	const prompt = await page.evaluate(() => navigator.clipboard.readText());

	const challenge = decodeUrl(/^http\S+#\S+$/m.exec(prompt)![0]);
	expect(challenge.creature).toEqual(creaturePreset('quadruped'));
	const guide = await request.get(/http\S+llms\.txt/.exec(prompt)![0]);
	expect(guide.ok()).toBe(true);
	expect(await guide.text()).toContain('# Brain API');
	const cli = await request.get(/http\S+creature\.mjs/.exec(prompt)![0]);
	expect(cli.ok()).toBe(true);
	expect(await cli.text()).toContain('creature evaluate');
});

for (const [kind, guideFile, present, absent] of [
	['Course', 'courses.txt', '### Obstacles', '## Creature'],
	['Critter', 'critters.txt', '## Creature', '### Obstacles']
]) {
	test(`makes a prompt for building a ${kind} from the wishes of a player`, async ({
		page,
		request
	}) => {
		await page.goto('/');
		await browserScore(page);
		await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.getByRole('button', { name: 'Create', exact: true }).click();
		await page.getByRole('button', { name: kind, exact: true }).click();
		await page.getByTestId('wishes').fill('Something "wide" & a bit icy');
		await page.getByTestId('copy-create-prompt').click();
		await expect(page.getByText('Prompt copied')).toBeVisible();
		const prompt = await page.evaluate(() => navigator.clipboard.readText());
		expect(prompt).toContain('Something "wide" & a bit icy');
		expect(prompt).toContain(`creature.mjs ${kind.toLowerCase()} `);
		expect(decodeUrl(/^http\S+#\S+$/m.exec(prompt)![0]).creature).toEqual(
			creaturePreset('quadruped')
		);
		const link = prompt.split(/\s+/).find((word) => word.endsWith(guideFile))!;
		const guide = await (await request.get(link)).text();
		expect(guide).toContain(`\n${present}\n`);
		expect(guide).not.toContain(`\n${absent}\n`);
	});
}

test('opens a course made by an assistant', async ({ page }) => {
	const world = normalizeWorld({
		name: 'Temple Run',
		sim: { duration: 5 },
		obstacles: [{ type: 'steps', x: 1, count: 3, depth: 0.4, height: 0.04 }]
	});
	const url = encodeChallenge({ world, creature: creaturePreset('biped') }, '');
	await page.goto('/' + hashOf(url));
	await browserScore(page);
	await expect(page.getByTestId('world-select')).toContainText('Temple Run');
	await page.getByRole('button', { name: 'AI agent' }).click();
	await expect(page.getByTestId('agent-prompt')).toContainText('in 5 seconds');
});

test('explains malformed URLs', async ({ page }) => {
	await page.goto('/#/1/notvalid/alsonot');
	await expect(page.getByRole('alert')).toContainText('segment');
});

test('races a ghost solution on the same challenge', async ({ page }) => {
	const challenge = { world: worldPreset('flat'), creature: creaturePreset('quadruped') };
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
