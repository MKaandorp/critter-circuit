/**
 * Application state. The URL fragment is the single source of truth for the
 * challenge and the brain: the three segments are kept as encoded strings so
 * that each can be replaced without touching the others.
 */

import { critterIdentity } from '../../packages/identity/index.ts';
import {
	CREATURES,
	WORLDS,
	type CreatureDef,
	type WorldDef
} from '../../packages/challenges/index.ts';
import {
	UrlError,
	brainSize,
	challengeId,
	decodeBrain,
	decodeCreature,
	decodeUrl,
	decodeWorld,
	encodeBrain,
	encodeCreature,
	encodeWorld,
	formatUrl,
	parseUrl,
	sizeReport,
	type UrlSizeReport
} from '../../packages/serialization/index.ts';
import { FORMAT_VERSION, LIMITS } from '../../packages/shared/limits.ts';
import type { EvaluationResult } from '../../packages/simulation/engine.ts';
import { SimRunner } from './sim/client.ts';
import { DEFAULT_BRAIN } from './default-brain.ts';

export type CameraMode = 'follow' | 'orbit';

export interface GhostState {
	url: string;
	brain: string;
	result: EvaluationResult | null;
	running: boolean;
	error: string | null;
}

function siteBase(): string {
	return `${location.origin}${location.pathname}`;
}

export class App {
	worldSeg = $state('');
	creatureSeg = $state('');
	world = $state.raw<WorldDef>(WORLDS[0].def);
	creature = $state.raw<CreatureDef>(CREATURES[0].def);
	brain = $state(DEFAULT_BRAIN);

	result = $state.raw<EvaluationResult | null>(null);
	/** Brain source the current result was computed with. */
	resultBrain = $state('');
	running = $state(false);
	simError = $state<string | null>(null);
	loadError = $state<string | null>(null);

	best = $state.raw<{ brain: string; score: number } | null>(null);

	time = $state(0);
	playing = $state(false);
	speed = $state(1);
	camera = $state<CameraMode>('follow');
	cameraResetToken = $state(0);

	ghost = $state<GhostState | null>(null);
	toast = $state<string | null>(null);

	private runner: SimRunner | undefined;
	private ghostRunner: SimRunner | undefined;
	private runToken = 0;

	brainSeg = $derived.by(() => {
		try {
			return encodeBrain(this.brain);
		} catch {
			return '';
		}
	});

	challengeUrl = $derived(
		this.worldSeg
			? formatUrl({
					base: siteBase(),
					version: FORMAT_VERSION,
					world: this.worldSeg,
					creature: this.creatureSeg
				})
			: ''
	);

	solutionUrl = $derived(
		this.worldSeg
			? formatUrl({
					base: siteBase(),
					version: FORMAT_VERSION,
					world: this.worldSeg,
					creature: this.creatureSeg,
					brain: this.brainSeg
				})
			: ''
	);

	sizes = $derived.by((): UrlSizeReport | null =>
		this.solutionUrl ? sizeReport(this.solutionUrl) : null
	);
	brainBytes = $derived(brainSize(this.brain).bytes);
	brainOverLimit = $derived(this.brainBytes > LIMITS.compressed.brain);
	id = $derived(challengeId({ world: this.world, creature: this.creature }));
	worldPresetId = $derived(
		WORLDS.find((w) => encodeWorld(w.def) === this.worldSeg)?.id ?? 'custom'
	);
	creaturePresetId = $derived(
		CREATURES.find((c) => encodeCreature(c.def) === this.creatureSeg)?.id ?? 'custom'
	);
	/** Who is on screen: follows the simulated brain, not the one being edited. */
	critter = $derived(critterIdentity(this.creature, this.result ? this.resultBrain : this.brain));
	ghostCritter = $derived(
		this.ghost?.brain ? critterIdentity(this.creature, this.ghost.brain) : null
	);
	dirty = $derived(this.brain !== this.resultBrain);
	duration = $derived(this.world.sim.duration);

	/** Load state from the current location hash (or defaults). */
	loadFromLocation() {
		const hash = location.hash;
		this.loadError = null;
		if (!hash || hash === '#' || hash === '#/') {
			this.setWorld(WORLDS[0].def);
			this.setCreature(CREATURES[0].def);
			this.brain = DEFAULT_BRAIN;
			this.writeHash();
			return;
		}
		try {
			const seg = parseUrl(hash);
			const world = decodeWorld(seg.world);
			const creature = decodeCreature(seg.creature);
			const brain = seg.brain ? decodeBrain(seg.brain) : undefined;
			this.worldSeg = seg.world;
			this.creatureSeg = seg.creature;
			this.world = world;
			this.creature = creature;
			if (brain !== undefined) this.brain = brain;
			else if (!this.brain) this.brain = DEFAULT_BRAIN;
		} catch (e) {
			this.loadError =
				e instanceof UrlError ? e.message : `Could not read this link: ${(e as Error).message}`;
			if (!this.worldSeg) {
				this.setWorld(WORLDS[0].def);
				this.setCreature(CREATURES[0].def);
			}
		}
		this.loadBest();
	}

	setWorld(def: WorldDef) {
		this.world = def;
		this.worldSeg = encodeWorld(def);
	}

	setCreature(def: CreatureDef) {
		this.creature = def;
		this.creatureSeg = encodeCreature(def);
	}

	selectWorld(id: string) {
		const p = WORLDS.find((w) => w.id === id);
		if (!p) return;
		this.setWorld(p.def);
		this.afterChallengeChange();
	}

	selectCreature(id: string) {
		const p = CREATURES.find((c) => c.id === id);
		if (!p) return;
		this.setCreature(p.def);
		this.afterChallengeChange();
	}

	private afterChallengeChange() {
		this.result = null;
		this.resultBrain = '';
		this.ghost = null;
		this.time = 0;
		this.loadBest();
		this.writeHash();
		void this.run();
	}

	writeHash() {
		const url = this.brainSeg ? this.solutionUrl : this.challengeUrl;
		const hash = url.slice(url.indexOf('#'));
		if (location.hash !== hash) history.replaceState(null, '', hash);
	}

	async run() {
		this.runner ??= new SimRunner();
		const token = ++this.runToken;
		const brain = this.brain;
		this.running = true;
		this.simError = null;
		try {
			const result = await this.runner.evaluate(
				{ world: this.world, creature: this.creature },
				brain
			);
			if (token !== this.runToken) return;
			this.result = result;
			this.resultBrain = brain;
			this.time = 0;
			this.playing = result.status !== 'brain-error';
			if (result.status !== 'brain-error' && (!this.best || result.score > this.best.score)) {
				this.best = { brain, score: result.score };
				this.saveBest();
			}
			(globalThis as unknown as { __critter?: unknown }).__critter = {
				lastResult: summarize(result),
				brain
			};
			this.writeHash();
		} catch (e) {
			if (token === this.runToken) this.simError = (e as Error).message;
		} finally {
			if (token === this.runToken) this.running = false;
		}
	}

	restoreBest() {
		if (this.best) this.brain = this.best.brain;
	}

	private storageKey() {
		return `critter-best:${this.id}`;
	}

	private loadBest() {
		try {
			const raw = localStorage.getItem(this.storageKey());
			this.best = raw ? (JSON.parse(raw) as { brain: string; score: number }) : null;
		} catch {
			this.best = null;
		}
	}

	private saveBest() {
		try {
			if (this.best) localStorage.setItem(this.storageKey(), JSON.stringify(this.best));
		} catch {
			/* storage may be unavailable */
		}
	}

	async compare(url: string) {
		const text = url.trim();
		if (!text) {
			this.ghost = null;
			return;
		}
		let decoded;
		try {
			decoded = decodeUrl(text);
		} catch (e) {
			this.ghost = {
				url: text,
				brain: '',
				result: null,
				running: false,
				error: (e as Error).message
			};
			return;
		}
		if (challengeId(decoded) !== this.id) {
			this.ghost = {
				url: text,
				brain: decoded.brain ?? '',
				result: null,
				running: false,
				error:
					'That link is a different challenge, so a ghost race is not possible. Open it to try that challenge instead.'
			};
			return;
		}
		if (!decoded.brain) {
			this.ghost = {
				url: text,
				brain: '',
				result: null,
				running: false,
				error: 'That link has no brain to race against.'
			};
			return;
		}
		this.ghost = { url: text, brain: decoded.brain, result: null, running: true, error: null };
		this.ghostRunner ??= new SimRunner();
		try {
			const result = await this.ghostRunner.evaluate(
				{ world: this.world, creature: this.creature },
				decoded.brain
			);
			if (this.ghost?.url === text) {
				this.ghost = { ...this.ghost, result, running: false };
				this.time = 0;
				this.playing = true;
			}
		} catch (e) {
			if (this.ghost?.url === text)
				this.ghost = { ...this.ghost, running: false, error: (e as Error).message };
		}
	}

	openUrl(url: string) {
		const hash = url.slice(url.indexOf('#'));
		location.hash = hash;
	}

	async copy(text: string, label: string) {
		try {
			await navigator.clipboard.writeText(text);
			this.flash(`${label} copied`);
		} catch {
			this.flash('Clipboard unavailable: copy from the address bar');
		}
	}

	flash(message: string) {
		this.toast = message;
		setTimeout(() => {
			if (this.toast === message) this.toast = null;
		}, 1800);
	}
}

function summarize(r: EvaluationResult) {
	const { replay, telemetry, ...rest } = r;
	void replay;
	void telemetry;
	return rest;
}
