import RAPIER from '@dimforge/rapier3d-deterministic-compat';

export type Rapier = typeof RAPIER;

let ready: Promise<Rapier> | undefined;

/**
 * Initialize the deterministic Rapier build once. The "-deterministic" build
 * is compiled with enhanced-determinism so that results are bit-identical
 * across platforms for the same engine version; "-compat" embeds the WASM
 * binary so the same module works in Node.js, browsers and Web Workers.
 */
export function loadRapier(): Promise<Rapier> {
	ready ??= RAPIER.init().then(() => RAPIER);
	return ready;
}
