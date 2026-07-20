// Bundles main.ts (+ the shared core/transport in ../src) into a single main.js
// for Obsidian. `node esbuild.config.mjs` watches; add `production` to build once.
import esbuild from 'esbuild';
import process from 'node:process';

const production = process.argv.includes('production');

const context = await esbuild.context({
	entryPoints: ['main.ts'],
	bundle: true,
	format: 'cjs',
	target: 'es2022',
	platform: 'browser',
	// Provided by Obsidian at runtime — never bundle these.
	external: ['obsidian', 'electron', '@codemirror/state', '@codemirror/view'],
	outfile: 'main.js',
	sourcemap: production ? false : 'inline',
	minify: production,
	treeShaking: true,
	logLevel: 'info',
});

if (production) {
	await context.rebuild();
	await context.dispose();
} else {
	await context.watch();
	console.log('watching for changes…');
}
