/**
 * Bundle the CLI and simulator into one dependency-free file:
 *
 *   node apps/cli/build.ts [out-file]     (default: static/creature.mjs)
 *
 * License notices go at the end of that file, and for the whole website in
 * `third-party-licenses.txt` next to it.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { build } from 'vite';
import { dependencyDirs, licenseNotices, manifest, moduleDirs } from './licenses.ts';

const root = join(import.meta.dirname, '..', '..');
const outFile = resolve(process.argv[2] ?? join(root, 'static', 'creature.mjs'));

const result = await build({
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

if (!('output' in result)) throw new Error('expected a single bundle');
const modules = result.output.flatMap((o) => (o.type === 'chunk' ? o.moduleIds : []));
const notices = [
	`Critter Circuit\n\n${readFileSync(join(root, 'LICENSE'), 'utf8')}`,
	`This file contains the following packages.\n\n${licenseNotices(moduleDirs(modules))}`
].join('\n');
appendFileSync(outFile, `\n${notices.trimEnd().replace(/^/gm, '// ').replace(/ +$/gm, '')}\n`);

// Svelte and SvelteKit are development dependencies, but their runtimes are part of the site.
const site = [...Object.keys(manifest(root).dependencies ?? {}), 'svelte', '@sveltejs/kit'];
writeFileSync(
	join(dirname(outFile), 'third-party-licenses.txt'),
	`Critter Circuit uses the following packages.\n\n${licenseNotices(dependencyDirs(site, root))}`
);
