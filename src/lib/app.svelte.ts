/**
 * Application state. The URL fragment is the single source of truth for the
 * challenge and the brain: the three segments are kept as encoded strings so
 * that each can be replaced without touching the others.
 */

import { critterIdentity, type CritterIdentity } from '../../packages/identity/index.ts';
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
	decodeWorld,
	encodeBrain,
	encodeCreature,
	encodeWorld,
	formatUrl,
	parseUrl,
	sizeReport
} from '../../packages/serialization/index.ts';
import { FORMAT_VERSION, LIMITS } from '../../packages/shared/limits.ts';
import type { EvaluationResult } from '../../packages/simulation/engine.ts';
import { SimRunner } from './sim/client.ts';
import { DEFAULT_BRAIN, RUNNING_BRAIN } from './default-brain.ts';
import { readPart, readable, type PartKind, type Parts } from './parts.ts';

/** Another critter with its own brain, racing on the same course. */
export interface Rival {
	id: number;
	creature: CreatureDef;
	brain: string;
	critter: CritterIdentity;
	result: EvaluationResult | null;
	running: boolean;
	error: string | null;
}

export const MAX_RIVALS = 7;

function siteBase(): string {
	return `${location.origin}${location.pathname}`;
}

export class App {
	worldSeg = $state('');
	creatureSeg = $state('');
	world = $state.raw<WorldDef>(WORLDS[0].def);
	creature = $state.raw<CreatureDef>(CREATURES[0].def);
	brain = $state(DEFAULT_BRAIN);
	/** Text in the course and critter editors, which only counts once it is applied. */
	drafts = $state({ course: '', critter: '' });
	partError = $state<{ kind: PartKind; message: string } | null>(null);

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
	cameraResetToken = $state(0);

	rivals = $state.raw<Rival[]>([]);
	raceError = $state<string | null>(null);
	/** The rival that the camera follows, or null for the player's own critter. */
	focus = $state<number | null>(null);
	toast = $state<string | null>(null);

	private runner: SimRunner | undefined;
	private rivalRunner: SimRunner | undefined;
	private nextRival = 1;
	private runToken = 0;
	/** The location hash that the current state belongs to. */
	private knownHash = '';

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

	/** Bytes used by each part of the link. */
	sizes = $derived.by(() => {
		if (!this.solutionUrl) return null;
		const [course, critter, brain] = sizeReport(this.solutionUrl).segments;
		return { course, critter, brain };
	});
	brainBytes = $derived(brainSize(this.brain).bytes);
	brainOverLimit = $derived(this.brainBytes > LIMITS.compressed.brain);
	id = $derived(challengeId({ world: this.world, creature: this.creature }));
	/** Who is on screen: follows the simulated brain, not the one being edited. */
	critter = $derived(critterIdentity(this.creature, this.result ? this.resultBrain : this.brain));
	changed = $derived({
		course: this.drafts.course !== readable('course', this.world),
		critter: this.drafts.critter !== readable('critter', this.creature)
	});
	dirty = $derived(this.brain !== this.resultBrain || this.changed.course || this.changed.critter);
	duration = $derived(this.world.sim.duration);

	/** Load state from the current location hash (or defaults). */
	loadFromLocation() {
		const hash = location.hash;
		this.knownHash = hash;
		this.loadError = null;
		if (!hash || hash === '#' || hash === '#/') {
			this.setWorld(WORLDS[0].def);
			this.setCreature(CREATURES[0].def);
			this.brain = RUNNING_BRAIN;
			this.loadBest();
			this.writeHash();
			return;
		}
		try {
			const seg = parseUrl(hash);
			const world = decodeWorld(seg.world);
			const creature = decodeCreature(seg.creature);
			const brain = seg.brain ? decodeBrain(seg.brain) : undefined;
			const sameCritter = encodeCreature(creature) === this.creatureSeg;
			// Encoded again, so that nothing else in the original link is passed on.
			this.setWorld(world);
			this.setCreature(creature);
			if (brain !== undefined) this.brain = brain;
			else if (!sameCritter) this.brain = DEFAULT_BRAIN;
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

	private setWorld(def: WorldDef) {
		const segment = encodeWorld(def);
		const moved = segment !== this.worldSeg;
		if (moved) this.clearRun();
		this.world = def;
		this.worldSeg = segment;
		// The others come along to the new course.
		if (moved) void this.simulateRivals(this.rivals);
		this.drafts.course = readable('course', def);
		this.partError = null;
	}

	/** The last run belongs to another course or critter now. */
	private clearRun() {
		this.result = null;
		this.resultBrain = '';
		this.time = 0;
	}

	private setCreature(def: CreatureDef) {
		const segment = encodeCreature(def);
		if (segment !== this.creatureSeg) this.clearRun();
		this.creature = def;
		this.creatureSeg = segment;
		this.drafts.critter = readable('critter', def);
		this.partError = null;
	}

	/** Replaces one part and keeps the others, as a step that the browser's Back button undoes. */
	load<K extends PartKind>(kind: K, part: Parts[K]) {
		this.writeHash();
		if (kind === 'course') this.setWorld(part as WorldDef);
		else if (kind === 'critter') this.setCreature(part as CreatureDef);
		else this.brain = part as string;
		this.partError = null;
		history.pushState(null, '', location.href);
		if (kind !== 'brain') this.afterChallengeChange();
		else {
			this.writeHash();
			void this.run();
		}
	}

	/** Reads what someone pasted; false if it is not usable, with the reason in `partError`. */
	paste(kind: PartKind, text: string): boolean {
		try {
			this.load(kind, readPart(kind, text));
			return true;
		} catch (e) {
			this.partError = { kind, message: (e as Error).message };
			return false;
		}
	}

	/** Applies edits to the course and critter; returns the part that has a mistake, if any. */
	apply(): PartKind | null {
		this.partError = null;
		let changed = false;
		for (const kind of ['course', 'critter'] as const) {
			if (!this.changed[kind]) continue;
			try {
				if (kind === 'course') this.setWorld(readPart(kind, this.drafts.course));
				else this.setCreature(readPart(kind, this.drafts.critter));
				changed = true;
			} catch (e) {
				this.partError = { kind, message: (e as Error).message };
				return kind;
			}
		}
		if (changed) this.afterChallengeChange();
		else void this.run();
		return null;
	}

	private afterChallengeChange() {
		this.loadBest();
		this.writeHash();
		void this.run();
	}

	/** Plays on, or from the start if the run has ended. */
	togglePlay() {
		if (!this.playing && this.time >= this.duration) this.time = 0;
		this.playing = !this.playing;
	}

	writeHash() {
		// Someone went to another link, which is about to be loaded: don't overwrite it.
		if (location.hash !== this.knownHash) return;
		const url = this.brainSeg ? this.solutionUrl : this.challengeUrl;
		const hash = url.slice(url.indexOf('#'));
		if (location.hash !== hash) history.replaceState(null, '', hash);
		this.knownHash = location.hash;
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
			if (token === this.runToken)
				this.simError = (e as Error).message.replace(/^(creature|world)\.\S+: /, '');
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

	/**
	 * Adds the critters and brains of one or more links, whatever course they were made for.
	 * Returns false if a link can't take part, with the reason in `raceError`.
	 */
	addRivals(text: string): boolean {
		this.raceError = null;
		const links = text.split(/\s+/).filter(Boolean);
		const entries: Pick<Rival, 'creature' | 'brain'>[] = [];
		for (const [i, link] of links.entries()) {
			const which = links.length > 1 ? `Link ${i + 1}: ` : '';
			try {
				const seg = parseUrl(link);
				if (!seg.brain) throw new Error('this link has no brain in it.');
				entries.push({ creature: decodeCreature(seg.creature), brain: decodeBrain(seg.brain) });
			} catch (e) {
				const message = which + (e as Error).message;
				this.raceError = message[0].toUpperCase() + message.slice(1);
				return false;
			}
		}
		return this.enter(entries);
	}

	/** Lets the best saved brain for this critter and course take part. */
	addBest() {
		if (this.best) this.enter([{ creature: this.creature, brain: this.best.brain }]);
	}

	private enter(entries: Pick<Rival, 'creature' | 'brain'>[]): boolean {
		const key = (e: (typeof entries)[number]) => `${encodeCreature(e.creature)}/${e.brain}`;
		const present = this.rivals.map(key);
		const keys = entries.map(key);
		const added = entries.filter(
			(_, i) => !present.includes(keys[i]) && keys.indexOf(keys[i]) === i
		);
		if (!added.length) {
			this.raceError = 'Already in the race.';
			return false;
		}
		if (this.rivals.length + added.length > MAX_RIVALS) {
			this.raceError = `There is room for ${MAX_RIVALS} others, and ${this.rivals.length} are in the race already.`;
			return false;
		}
		const rivals = added.map(({ creature, brain }) => ({
			id: this.nextRival++,
			creature,
			brain,
			critter: critterIdentity(creature, brain),
			result: null,
			running: true,
			error: null
		}));
		this.rivals = [...this.rivals, ...rivals];
		void this.simulateRivals(rivals).then(() => {
			// Start together.
			this.time = 0;
			this.playing = Boolean(this.result?.replay);
		});
		return true;
	}

	removeRival(id: number) {
		this.rivals = this.rivals.filter((r) => r.id !== id);
		if (this.focus === id) this.focus = null;
	}

	/** Continue with a rival; it leaves the list, because it is now the player's own. */
	adopt(rival: Rival) {
		this.removeRival(rival.id);
		if (encodeCreature(rival.creature) === this.creatureSeg) {
			this.load('brain', rival.brain);
			return;
		}
		// One step for the browser's Back button.
		this.writeHash();
		history.pushState(null, '', location.href);
		this.setCreature(rival.creature);
		this.brain = rival.brain;
		this.afterChallengeChange();
	}

	private async simulateRivals(rivals: Rival[]) {
		if (!rivals.length) return;
		this.rivalRunner ??= new SimRunner();
		const runner = this.rivalRunner;
		const course = this.worldSeg;
		const world = this.world;
		const update = (id: number, change: Partial<Rival>) => {
			// The course may have changed in the meantime.
			if (course !== this.worldSeg) return;
			this.rivals = this.rivals.map((r) => (r.id === id ? { ...r, ...change } : r));
		};
		for (const { id } of rivals) update(id, { result: null, running: true, error: null });
		await Promise.all(
			rivals.map(async ({ id, creature, brain }) => {
				try {
					const result = await runner.evaluate({ world, creature }, brain);
					update(id, { result, running: false, error: result.error?.message ?? null });
				} catch (e) {
					update(id, { running: false, error: (e as Error).message });
				}
			})
		);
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
