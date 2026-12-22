import { expect, test, type Page } from '@playwright/test';
import {
	creaturePreset,
	normalizeCreature,
	normalizeWorld,
	worldPreset
} from '../packages/challenges/index.ts';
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
	// The first critter a visitor sees gets somewhere.
	expect(await browserScore(page)).toBeGreaterThan(5);
	await expect(page.getByTestId('tab-course')).toContainText('Flat Sprint');
});

test('editing and running a brain updates the score and the shareable URL', async ({ page }) => {
	const url = encodeChallenge(
		{ world: worldPreset('flat'), creature: creaturePreset('quadruped') },
		''
	);
	await page.goto('/' + hashOf(url));
	await browserScore(page);
	await page.getByTestId('code').click();
	await page.getByTestId('brain-editor').fill(SINE);
	await page.getByTestId('run').click();
	await expect
		.poll(() => page.url(), { timeout: 10_000 })
		.toContain(hashOf(encodeSolution(decodeUrl(url), SINE, '')));
	// The URL updates while the simulation is still running and the previous score
	// is still shown. "Run again" means the result belongs to the current brain.
	await expect(page.getByTestId('run')).toHaveText('Run again', { timeout: 60_000 });
	const { name, title } = critterIdentity(creaturePreset('quadruped'), SINE);
	await expect(page.getByTestId('tab-brain')).toContainText(name);
	await expect(page).toHaveTitle(new RegExp(`^${title}`));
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
	expect(prompt).not.toContain('My wishes');

	// Wishes are optional for a brain, so they are out of the way until asked for.
	await expect(page.getByTestId('wishes')).toBeHidden();
	await page.getByText('Add a wish').click();
	await page.getByTestId('wishes').fill('Hop like a kangaroo');
	await expect(page.getByTestId('wishes')).toBeVisible();
	await page.getByTestId('copy-prompt').click();
	await expect
		.poll(() => page.evaluate(() => navigator.clipboard.readText()))
		.toContain('Hop like a kangaroo');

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
	['course', 'courses.txt', '### Obstacles', '## Creature'],
	['critter', 'critters.txt', '## Creature', '### Obstacles']
]) {
	test(`makes a prompt for building a ${kind} from the wishes of a player`, async ({
		page,
		request
	}) => {
		await page.goto('/');
		await browserScore(page);
		await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.getByTestId(`tab-${kind}`).click();
		await page.getByTestId('wishes').fill('Something "wide" & a bit icy');
		await page.getByTestId('copy-prompt').click();
		await expect(page.getByText('Prompt copied')).toBeVisible();
		const prompt = await page.evaluate(() => navigator.clipboard.readText());
		expect(prompt).toContain('Something "wide" & a bit icy');
		expect(prompt).toContain(`creature.mjs ${kind} `);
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
	await expect(page.getByTestId('tab-course')).toContainText('Temple Run');
	await expect(page.getByTestId('prompt')).toContainText('in 5 seconds');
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
	await page.getByLabel('Link to race against').fill(ghostUrl);
	await page.getByRole('button', { name: 'Start race' }).click();
	const expected = (await nodeScore(ghostUrl)).toFixed(2);
	await expect(page.locator('.versus .g')).toContainText(expected, { timeout: 60_000 });
});

test('edits a course as text and explains mistakes', async ({ page }) => {
	await page.goto('/');
	await browserScore(page);
	await page.getByTestId('tab-course').click();
	await page.getByTestId('code').click();
	const editor = page.getByTestId('course-editor');
	await editor.fill('{ "name": "Mine", "gravity": 99 }');
	// Mistakes are also found from another tab, and nothing is lost.
	await page.getByTestId('tab-brain').click();
	await page.getByRole('button', { name: 'Make with AI' }).click();
	await page.getByTestId('run').click();
	await expect(page.getByTestId('part-error')).toContainText('gravity');
	await expect(editor).toHaveValue(/99/);

	await editor.fill('{ "name": "Mine", "gravity": 5, "sim": { "duration": 4 } }');
	await page.getByTestId('run').click();
	await expect(page.getByTestId('tab-course')).toContainText('Mine');
	await expect(page.getByTestId('run')).toHaveText('Run again', { timeout: 60_000 });
	expect(decodeUrl(page.url()).world.gravity).toBe(5);
	expect(await browserScore(page)).toBe(await nodeScore(page.url()));
});

test('copies a critter from one link and puts it on another course', async ({ page }) => {
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	const start = { world: worldPreset('uphill'), creature: creaturePreset('snake') };
	await page.goto('/' + hashOf(encodeSolution(start, SINE.replace('8', '5'), '')));
	await browserScore(page);
	const before = page.url();
	const copy = async (form: string) => {
		await page.getByRole('button', { name: 'Copy', exact: false }).first().click();
		await page.getByRole('button', { name: form }).click();
		return page.evaluate(() => navigator.clipboard.readText());
	};
	await page.getByTestId('tab-critter').click();
	expect(await copy('Link code')).toBe(before.split('/').at(-2));
	expect(normalizeCreature(JSON.parse(await copy('Readable text')))).toEqual(start.creature);

	const other = encodeChallenge(
		{ world: worldPreset('course'), creature: creaturePreset('biped') },
		'https://elsewhere.example/'
	);
	await page.getByLabel('Load critter').fill(other);
	await page.keyboard.press('Enter');
	await expect.poll(() => decodeUrl(page.url()).creature).toEqual(creaturePreset('biped'));
	expect(decodeUrl(page.url()).world).toEqual(start.world);
	expect(decodeUrl(page.url()).brain).toBe(decodeUrl(before).brain);
	await browserScore(page);

	await page.goBack();
	await expect.poll(() => page.url()).toBe(before);
	await page.getByTestId('code').click();
	await expect(page.getByTestId('critter-editor')).toHaveValue(/seg1/);
	await expect(page.getByTestId('brain-editor')).toHaveCount(0);
});

test('fits on a phone', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 720 });
	await page.goto('/');
	await browserScore(page);
	for (const part of ['course', 'critter', 'brain']) {
		await page.getByTestId(`tab-${part}`).click();
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
	}
});

test('loads a brain from a link, and shows the score at the end', async ({ page }) => {
	await page.goto('/');
	await browserScore(page);
	const challenge = { world: worldPreset('flat'), creature: creaturePreset('quadruped') };
	const link = encodeSolution(challenge, SINE, 'https://elsewhere.example/');
	await page.getByLabel('Load brain').fill(link);
	await page.keyboard.press('Enter');
	const expected = await nodeScore(link);
	const score = page.getByTestId('score');
	await expect(score).toHaveAttribute('data-score', String(expected), { timeout: 60_000 });
	expect(page.url()).toContain(hashOf(link));
	await page.getByLabel('Timeline').press('End');
	await expect(score).toHaveText(new RegExp(`^\\s*${expected.toFixed(2)}`));
	await expect(page.locator('.hud')).toContainText('score');
});

test('keeps the other parts close to the one that is open', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/');
	await browserScore(page);
	for (const view of ['ai', 'code']) {
		if (view === 'code') await page.getByTestId('code').click();
		for (const part of ['course', 'critter']) {
			await page.getByTestId(`tab-${part}`).click();
			const brain = (await page.getByTestId('tab-brain').boundingBox())!;
			expect(brain.y + brain.height).toBeLessThan(780);
		}
	}
});

test('loading a part keeps the other two', async ({ page }) => {
	const start = { world: worldPreset('flat'), creature: creaturePreset('quadruped') };
	const other = { world: worldPreset('uphill'), creature: creaturePreset('tripod') };
	const otherBrain = SINE.replace('s.t * 6', 's.t * 4');
	const link = encodeSolution(other, otherBrain, 'https://elsewhere.example/');
	for (const part of ['course', 'critter', 'brain']) {
		await page.goto('/' + hashOf(encodeSolution(start, SINE, '')));
		await browserScore(page);
		await page.getByTestId(`tab-${part}`).click();
		await page.getByLabel(`Load ${part}`).fill(link);
		await page.keyboard.press('Enter');
		const expected = encodeSolution(
			{
				world: part === 'course' ? other.world : start.world,
				creature: part === 'critter' ? other.creature : start.creature
			},
			part === 'brain' ? otherBrain : SINE,
			''
		);
		await expect.poll(() => hashOf(page.url())).toBe(hashOf(expected));
	}
});

test('loads an example, and explains a link that does not fit', async ({ page }) => {
	await page.goto('/');
	await browserScore(page);
	await page.getByTestId('tab-critter').click();
	const load = page.getByLabel('Load critter');
	await load.fill('not a critter');
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('part-error')).toBeVisible();
	await expect(load).toHaveValue('not a critter');
	await page.getByRole('button', { name: 'Examples' }).click();
	await page.getByRole('button', { name: 'A snake' }).click();
	await expect.poll(() => decodeUrl(page.url()).creature).toEqual(creaturePreset('snake'));
	await expect(page.getByTestId('part-error')).toBeHidden();
});
