/** License notices of the packages that the website and `creature.mjs` contain. */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

interface Manifest {
	name: string;
	version: string;
	license?: string;
	author?: string | { name?: string };
	homepage?: string;
	dependencies?: Record<string, string>;
}

/** The package.json in this directory. */
export const manifest = (dir: string): Manifest =>
	JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;

function findPackage(name: string, from: string): string {
	for (let dir = from; ; dir = dirname(dir)) {
		const path = join(dir, 'node_modules', name);
		if (existsSync(join(path, 'package.json'))) return realpathSync(path);
		if (dir === dirname(dir)) throw new Error(`package ${name} not found from ${from}`);
	}
}

/** Directories of the named packages and everything they depend on. */
export function dependencyDirs(names: string[], root: string): string[] {
	const dirs = new Set<string>();
	const visit = (name: string, from: string) => {
		const dir = findPackage(name, from);
		if (dirs.has(dir)) return;
		dirs.add(dir);
		for (const dependency of Object.keys(manifest(dir).dependencies ?? {})) visit(dependency, dir);
	};
	for (const name of names) visit(name, root);
	return [...dirs];
}

/** Directories of the packages that bundled modules come from. */
export function moduleDirs(moduleIds: string[]): string[] {
	const dirs = moduleIds.flatMap(
		(id) => /^\0?(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(id)?.[1] ?? []
	);
	return [...new Set(dirs)];
}

/** The license texts of these packages. Packages with the same text share one entry. */
export function licenseNotices(dirs: string[]): string {
	const packagesByText = new Map<string, Set<string>>();
	for (const dir of dirs) {
		const { name, version, license, author, homepage } = manifest(dir);
		const files = readdirSync(dir)
			.filter((file) => /^(licen[cs]e|notice|copying)/i.test(file))
			.sort();
		let text = files.map((file) => readFileSync(join(dir, file), 'utf8').trim()).join('\n\n');
		if (!text) {
			if (!license) throw new Error(`${name}@${version} has no license`);
			const by = typeof author === 'string' ? author : author?.name;
			text = [`License: ${license}`, by && `Author: ${by}`, homepage].filter(Boolean).join('\n');
		}
		text = text.replaceAll('\r\n', '\n');
		packagesByText.set(text, (packagesByText.get(text) ?? new Set()).add(`${name}@${version}`));
	}
	return [...packagesByText]
		.map(([text, packages]) => `${[...packages].sort().join('\n')}\n\n${text}\n`)
		.sort()
		.join(`\n${'-'.repeat(72)}\n\n`);
}
