/**
 * Entry point of the single-file build (`creature.mjs`) that the website
 * serves. The same file is three things:
 *
 *   node creature.mjs evaluate ...                     the CLI
 *   import { createEvaluator } from './creature.mjs'   a library for search scripts
 *   new Worker('creature.mjs', { argv: [marker] })     its own pool worker
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import { POOL_WORKER_ARG, setPoolWorkerUrl } from '../../packages/simulation/pool.ts';
import { main } from './main.ts';

export * from '../../packages/serialization/index.ts';
export * from '../../packages/simulation/index.ts';
export { createEvaluatorPool } from '../../packages/simulation/pool.ts';

if (!isMainThread && process.argv.includes(POOL_WORKER_ARG)) {
	await import('../../packages/simulation/pool-worker.ts');
} else {
	setPoolWorkerUrl(new URL(import.meta.url));
	const script = process.argv[1];
	if (isMainThread && script && isThisFile(script)) {
		try {
			process.exitCode = await main(process.argv.slice(2));
		} catch (e) {
			process.stderr.write(`error: ${(e as Error).message}\n`);
			process.exitCode = 1;
		}
	}
}

function isThisFile(path: string): boolean {
	try {
		return realpathSync(path) === fileURLToPath(import.meta.url);
	} catch {
		return false;
	}
}
