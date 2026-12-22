/**
 * Bundle the CLI and simulator into one dependency-free file:
 *
 *   node apps/cli/build.ts [out-file]     (default: static/creature.mjs)
 */
import { basename, dirname, join, resolve } from 'node:path';
import { build } from 'vite';

const root = join(import.meta.dirname, '..', '..');
const outFile = resolve(process.argv[2] ?? join(root, 'static', 'creature.mjs'));

await build({
	configFile: false,
	root,
	logLevel: 'warn',
	publicDir: false,
	// TypeScript would triple the size; the standalone CLI takes JavaScript brains only.
	ssr: { noExternal: true, external: ['typescript'] },
	build: {
		ssr: join(import.meta.dirname, 'standalone.ts'),
		outDir: dirname(outFile),
		emptyOutDir: false,
		// Readable on purpose: an uncaught error prints its source line, and one
		// minified line would flood an agent's context.
		minify: false,
		target: 'node20',
		rolldownOptions: { output: { codeSplitting: false, entryFileNames: basename(outFile) } }
	}
});
