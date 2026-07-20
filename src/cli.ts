#!/usr/bin/env node
// otf — CLI wrapper around the environment-agnostic core. Parses a markdown
// note's frontmatter with gray-matter and feeds it to the same mapper the
// Obsidian plugin will use (which feeds it app.metadataCache output instead).
//
//   otf build <note.md ...>   map to JSON (stdout / --outdir)
//   otf push  <note.md ...>   map and upsert into Foundry via the relay
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import matter from 'gray-matter';
import type { FoundryDocument, MapResult } from './core/index.ts';
import { mapNote, slugify } from './core/index.ts';
import type { RelayConfig } from './transport/index.ts';
import { RelayClient } from './transport/index.ts';

const USAGE = `otf — Obsidian → Foundry document builder

Usage:
  otf build <note.md> [more.md ...] [options]     map to JSON
  otf push  <note.md> [more.md ...] [options]     map + upsert into Foundry

Options:
  --system <id>      Foundry system id (default: projectfu, or note "system" frontmatter)
  --outdir <dir>     build: write <slug>.json into <dir> (default: stdout)
  --out <file>       build: write a single note's JSON to <file>
  --relay <url>      push: relay base URL      (env OTF_RELAY_URL)
  --api-key <key>    push: relay x-api-key      (env OTF_API_KEY)
  --client-id <id>   push: connected world id   (env OTF_CLIENT_ID)
  -h, --help         Show this help
`;

interface Options {
	system?: string;
	outdir?: string;
	out?: string;
	relay?: string;
	apiKey?: string;
	clientId?: string;
}

interface Mapped {
	stem: string;
	vaultId: string;
	result: MapResult;
}

async function main(argv: string[]): Promise<number> {
	const args = argv.slice(2);
	if (!args.length || args[0] === '-h' || args[0] === '--help') {
		process.stdout.write(USAGE);
		return 0;
	}
	const cmd = args.shift();
	if (cmd !== 'build' && cmd !== 'push') {
		process.stderr.write(`Unknown command "${cmd}".\n\n${USAGE}`);
		return 1;
	}

	const files: string[] = [];
	const opts: Options = {};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--system') opts.system = args[++i];
		else if (a === '--outdir') opts.outdir = args[++i];
		else if (a === '--out') opts.out = args[++i];
		else if (a === '--relay') opts.relay = args[++i];
		else if (a === '--api-key') opts.apiKey = args[++i];
		else if (a === '--client-id') opts.clientId = args[++i];
		else if (a.startsWith('-')) {
			process.stderr.write(`Unknown option "${a}".\n`);
			return 1;
		} else files.push(a);
	}
	if (!files.length) {
		process.stderr.write(`No input files.\n\n${USAGE}`);
		return 1;
	}

	return cmd === 'build' ? runBuild(files, opts) : runPush(files, opts);
}

function runBuild(files: string[], opts: Options): number {
	let failed = 0;
	for (const file of files) {
		const m = mapFile(file, opts);
		if (!m || !emit(m, opts, files.length > 1)) failed++;
	}
	return failed ? 1 : 0;
}

async function runPush(files: string[], opts: Options): Promise<number> {
	const config = resolveRelayConfig(opts);
	if ('error' in config) {
		process.stderr.write(`${config.error}\n`);
		return 1;
	}
	const client = new RelayClient(config);
	let failed = 0;
	for (const file of files) {
		const m = mapFile(file, opts);
		if (!m) {
			failed++;
			continue;
		}
		for (const w of m.result.warnings) process.stderr.write(`  ⚠ ${m.stem}: ${w}\n`);
		if (!m.result.ok || !m.result.doc) {
			logErr(file, m.result.errors);
			failed++;
			continue;
		}
		const r = await client.pushActor(m.result.doc);
		if (r.ok) process.stderr.write(`  ✓ pushed ${m.stem} → Actor.${r.foundryId} (vaultId: ${r.vaultId})\n`);
		else {
			process.stderr.write(`  ✗ push failed ${m.stem}: ${r.error}\n`);
			failed++;
		}
	}
	return failed ? 1 : 0;
}

function mapFile(file: string, opts: Options): Mapped | null {
	const path = resolve(file);
	if (!existsSync(path)) {
		logErr(file, ['file not found']);
		return null;
	}
	const { data: frontmatter, content: body } = matter(readFileSync(path, 'utf8'));
	const systemId = opts.system ?? (frontmatter['system'] as string) ?? (frontmatter['fu-system'] as string) ?? 'projectfu';
	const stem = basename(file, extname(file));
	// Stable id for idempotent create-or-update: explicit frontmatter `id`, else
	// the note's path relative to cwd (a stand-in for the vault-relative path the
	// plugin will use).
	const vaultId = (frontmatter['id'] as string) ?? slugify(relative(process.cwd(), path).replace(/\.[^.]+$/, ''));
	return { stem, vaultId, result: mapNote({ systemId, frontmatter, body, vaultId }) };
}

function emit(m: Mapped, opts: Options, many: boolean): boolean {
	for (const w of m.result.warnings) process.stderr.write(`  ⚠ ${m.stem}: ${w}\n`);
	if (!m.result.ok || !m.result.doc) {
		logErr(m.stem, m.result.errors);
		return false;
	}
	const doc: FoundryDocument = m.result.doc;
	const json = JSON.stringify(doc, null, 2);
	const dest = opts.out && !many ? resolve(opts.out) : opts.outdir ? join(resolve(opts.outdir), `${slugify(m.stem)}.json`) : null;
	if (dest) {
		mkdirSync(dirname(dest), { recursive: true });
		writeFileSync(dest, json + '\n');
		process.stderr.write(`  ✓ ${m.stem} → ${relative(process.cwd(), dest)} (vaultId: ${m.vaultId})\n`);
	} else {
		if (many) process.stdout.write(`// ${m.stem} (vaultId: ${m.vaultId})\n`);
		process.stdout.write(json + '\n');
	}
	return true;
}

function resolveRelayConfig(opts: Options): RelayConfig | { error: string } {
	const baseUrl = opts.relay ?? process.env['OTF_RELAY_URL'];
	const apiKey = opts.apiKey ?? process.env['OTF_API_KEY'];
	const clientId = opts.clientId ?? process.env['OTF_CLIENT_ID'];
	const missing: string[] = [];
	if (!baseUrl) missing.push('--relay / OTF_RELAY_URL');
	if (!apiKey) missing.push('--api-key / OTF_API_KEY');
	if (!clientId) missing.push('--client-id / OTF_CLIENT_ID');
	if (missing.length) return { error: `push: missing relay config: ${missing.join(', ')}` };
	return { baseUrl: baseUrl!, apiKey: apiKey!, clientId: clientId! };
}

function logErr(file: string, errors: string[]): void {
	process.stderr.write(`  ✗ ${file}:\n`);
	for (const e of errors) process.stderr.write(`      - ${e}\n`);
}

process.exit(await main(process.argv));
