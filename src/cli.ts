#!/usr/bin/env node
// otf — CLI wrapper around the environment-agnostic core. Parses a markdown
// note's frontmatter with gray-matter and feeds it to the same mapper the
// Obsidian plugin will use (which feeds it app.metadataCache output instead).
//
//   otf build <note.md|dir ...>   map to JSON (stdout / --outdir)
//   otf push  <note.md|dir ...>   map and upsert into Foundry via the relay
//
// Directories are expanded to every .md inside them. `[[wikilinks]]` (e.g. in
// an NPC's attacks) are resolved against the vault (cwd, or --vault).
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import matter from 'gray-matter';
import type { FoundryDocument, Frontmatter, JournalSource, MapResult, NoteResolver, ResolvedNote } from './core/index.ts';
import { buildJournalEntry, importFoundryDoc, mapNote, renderNote, slugify, spliceManagedBlock } from './core/index.ts';
import type { RelayConfig } from './transport/index.ts';
import { RelayClient } from './transport/index.ts';

const USAGE = `otf — Obsidian → Foundry document builder

Usage:
  otf build  <note.md|dir> [more ...] [options]    map to JSON
  otf push   <note.md|dir> [more ...] [options]    map + upsert into Foundry
  otf pull   [options]                             mirror Foundry actors into notes
  otf import <system/src/packs> --outdir <dir>     convert system pack JSON → notes

  # journals: a single note with "type: journal" pushes as a one-page entry;
  # bundle a folder into ONE multi-page entry with --journal:
  otf push --journal <dir> [--name <entry>]        folder -> one JournalEntry

Options:
  --system <id>      Foundry system id (default: projectfu, or note "system" frontmatter)
  --vault <dir>      vault root for resolving [[links]] (default: cwd)
  --outdir <dir>     build: write <slug>.json into <dir> (default: stdout)
                     pull: root for mirrored notes (default: <vault>/Actors)
  --out <file>       build: write a single note's JSON to <file>
  --type <list>      pull: actor subtypes, comma-separated (default: character,party,stash)
  --journal          bundle the inputs into ONE multi-page JournalEntry
  --name <name>      --journal: the entry name (default: input folder name)
  --pack <id>        push: upsert into a compendium pack (e.g. world.my-bestiary)
                     instead of the world; needs execute-js enabled in the relay
  --relay <url>      push/pull: relay base URL   (env OTF_RELAY_URL)
  --api-key <key>    push/pull: relay x-api-key   (env OTF_API_KEY)
  --client-id <id>   push/pull: connected world id (env OTF_CLIENT_ID)
  -h, --help         Show this help
`;

interface Options {
	system?: string;
	vault?: string;
	outdir?: string;
	out?: string;
	type?: string;
	journal?: boolean;
	name?: string;
	pack?: string;
	relay?: string;
	apiKey?: string;
	clientId?: string;
}

const DEFAULT_PULL_TYPES = ['character', 'party', 'stash'];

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
	if (cmd !== 'build' && cmd !== 'push' && cmd !== 'pull' && cmd !== 'import') {
		process.stderr.write(`Unknown command "${cmd}".\n\n${USAGE}`);
		return 1;
	}

	const inputs: string[] = [];
	const opts: Options = {};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--system') opts.system = args[++i];
		else if (a === '--vault') opts.vault = args[++i];
		else if (a === '--outdir') opts.outdir = args[++i];
		else if (a === '--out') opts.out = args[++i];
		else if (a === '--type') opts.type = args[++i];
		else if (a === '--journal') opts.journal = true;
		else if (a === '--name') opts.name = args[++i];
		else if (a === '--pack') opts.pack = args[++i];
		else if (a === '--relay') opts.relay = args[++i];
		else if (a === '--api-key') opts.apiKey = args[++i];
		else if (a === '--client-id') opts.clientId = args[++i];
		else if (a.startsWith('-')) {
			process.stderr.write(`Unknown option "${a}".\n`);
			return 1;
		} else inputs.push(a);
	}

	if (cmd === 'import') return runImport(inputs, opts);
	if (cmd === 'pull') return runPull(opts);

	if (!inputs.length) {
		process.stderr.write(`No input files.\n\n${USAGE}`);
		return 1;
	}

	const files = expandInputs(inputs);
	if (!files.length) {
		process.stderr.write('No .md files found in the given inputs.\n');
		return 1;
	}
	const vaultRoot = resolve(opts.vault ?? process.cwd());
	const resolver = buildResolver(vaultRoot);

	if (opts.journal) return runJournal(cmd, inputs, files, opts);
	return cmd === 'build' ? runBuild(files, opts, resolver) : runPush(files, opts, resolver);
}

/** Bundle every input note into ONE multi-page JournalEntry (folder = entry). */
async function runJournal(cmd: string, inputs: string[], files: string[], opts: Options): Promise<number> {
	const entryName = opts.name ?? (basename(inputs[0]!.replace(/[/\\]+$/, ''), extname(inputs[0]!)) || 'Journal');
	const vaultId = slugify(`journal/${entryName}`);
	const sources: JournalSource[] = files.map((f) => ({ name: basename(f, extname(f)), body: matter(readFileSync(f, 'utf8')).content }));
	const m = buildJournalEntry({ name: entryName, vaultId, sources });
	for (const w of m.warnings) process.stderr.write(`  ⚠ ${entryName}: ${w}\n`);
	if (!m.ok || !m.doc) {
		logErr(entryName, m.errors);
		return 1;
	}
	if (cmd === 'build') return emit({ stem: entryName, vaultId, result: m }, opts, false) ? 0 : 1;

	const config = resolveRelayConfig(opts);
	if ('error' in config) {
		process.stderr.write(`${config.error}\n`);
		return 1;
	}
	const r = await new RelayClient(config).push(m.doc, { pack: opts.pack });
	if (r.ok) {
		process.stderr.write(`  ✓ pushed ${entryName} (${m.doc.pages?.length ?? 0} pages) → ${r.documentClass}.${r.foundryId}${opts.pack ? ` in ${opts.pack}` : ''}\n`);
		return 0;
	}
	process.stderr.write(`  ✗ push failed ${entryName}: ${r.error}\n`);
	return 1;
}

function runBuild(files: string[], opts: Options, resolver: NoteResolver): number {
	let failed = 0;
	for (const file of files) {
		const m = mapFile(file, opts, resolver);
		if (!m || !emit(m, opts, files.length > 1)) failed++;
	}
	return failed ? 1 : 0;
}

async function runPush(files: string[], opts: Options, resolver: NoteResolver): Promise<number> {
	const config = resolveRelayConfig(opts);
	if ('error' in config) {
		process.stderr.write(`${config.error}\n`);
		return 1;
	}
	const client = new RelayClient(config);
	let failed = 0;
	for (const file of files) {
		const m = mapFile(file, opts, resolver);
		if (!m) {
			failed++;
			continue;
		}
		if (m.result.skipped) {
			process.stderr.write(`  – skipped ${m.stem} (no fu-type)\n`);
			continue;
		}
		for (const w of m.result.warnings) process.stderr.write(`  ⚠ ${m.stem}: ${w}\n`);
		if (!m.result.ok || !m.result.doc) {
			logErr(file, m.result.errors);
			failed++;
			continue;
		}
		const r = await client.push(m.result.doc, { pack: opts.pack });
		if (r.ok) process.stderr.write(`  ✓ pushed ${m.stem} → ${r.documentClass}.${r.foundryId}${opts.pack ? ` in ${opts.pack}` : ''} (vaultId: ${r.vaultId})\n`);
		else {
			process.stderr.write(`  ✗ push failed ${m.stem}: ${r.error}\n`);
			failed++;
		}
	}
	return failed ? 1 : 0;
}

// --- import (system pack JSON -> authoring notes) --------------------------

function runImport(inputs: string[], opts: Options): number {
	const src = inputs[0];
	if (!src) {
		process.stderr.write('import: give the system pack source dir (e.g. .../src/packs).\n');
		return 1;
	}
	const root = resolve(src);
	if (!existsSync(root) || !statSync(root).isDirectory()) {
		process.stderr.write(`import: "${src}" is not a directory.\n`);
		return 1;
	}
	const systemId = opts.system ?? 'projectfu';
	const outRoot = resolve(opts.outdir ?? join(process.cwd(), 'Compendium'));
	// A pack source dir holds either JSON docs directly, or subfolders per pack.
	const packDirs = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
	const targets = packDirs.length ? packDirs.map((d) => [d, join(root, d)] as const) : [['', root] as const];

	let written = 0;
	let skipped = 0;
	const byType: Record<string, number> = {};
	for (const [pack, dir] of targets) {
		for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('folders_') && !f.startsWith('_'))) {
			let doc: Record<string, unknown>;
			try {
				doc = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Record<string, unknown>;
			} catch {
				continue;
			}
			const note = importFoundryDoc({ systemId, doc });
			if (!note) {
				skipped++;
				continue;
			}
			const name = typeof doc['name'] === 'string' ? doc['name'] : note.fuType;
			const dest = join(outRoot, pack || note.fuType, `${safeFileName(name)}.md`);
			mkdirSync(dirname(dest), { recursive: true });
			writeFileSync(dest, matter.stringify('\n' + note.body.trim() + '\n', note.frontmatter));
			written++;
			byType[note.fuType] = (byType[note.fuType] ?? 0) + 1;
		}
	}
	process.stderr.write(`Imported ${written} notes → ${relative(process.cwd(), outRoot)}/  (${skipped} skipped: effects/qualities/tables)\n`);
	process.stderr.write(`  by type: ${Object.entries(byType).map(([t, n]) => `${t} ${n}`).join(', ')}\n`);
	return 0;
}

// --- pull (reverse: Foundry -> Obsidian) -----------------------------------

async function runPull(opts: Options): Promise<number> {
	const config = resolveRelayConfig(opts);
	if ('error' in config) {
		process.stderr.write(`${config.error}\n`);
		return 1;
	}
	const systemId = opts.system ?? 'projectfu';
	const wanted = new Set((opts.type ?? DEFAULT_PULL_TYPES.join(',')).split(',').map((s) => s.trim()).filter(Boolean));
	const outRoot = resolve(opts.outdir ?? join(opts.vault ?? process.cwd(), 'Actors'));

	const client = new RelayClient(config);
	const listed = await client.search('documentType:Actor');
	if (!listed.ok) {
		process.stderr.write(`  ✗ search failed: ${listed.error}\n`);
		return 1;
	}
	const hits = listed.hits.filter((h) => wanted.has(h.subType));
	if (!hits.length) {
		process.stderr.write(`No actors of type ${[...wanted].join('/')} found.\n`);
		return 0;
	}
	// uuid -> name over ALL actors, so party members resolve to [[links]] even
	// when that member's own type wasn't requested.
	const nameByUuid = new Map(listed.hits.map((h) => [h.uuid, h.name]));
	const resolveUuid = (uuid: string): string | undefined => nameByUuid.get(uuid);
	const usedPaths = new Map<string, string>(); // dest -> uuid, to avoid clobbering same-named actors

	let failed = 0;
	let pulled = 0;
	for (const hit of hits) {
		const got = await client.get(hit.uuid);
		if (!got.ok || !got.data) {
			process.stderr.write(`  ✗ ${hit.name}: get failed — ${got.error ?? 'no data'}\n`);
			failed++;
			continue;
		}
		const r = renderNote({ systemId, doc: got.data, resolveUuid });
		if (!r.ok || !r.body || !r.frontmatter) {
			logErr(hit.name, r.errors);
			failed++;
			continue;
		}
		const dest = uniqueDest(join(outRoot, r.subType ?? hit.subType, `${safeFileName(r.name ?? hit.name)}.md`), hit.uuid, usedPaths);
		writePulledNote(dest, r.frontmatter, r.body);
		process.stderr.write(`  ✓ pulled ${hit.subType}/${r.name} → ${relative(process.cwd(), dest)}\n`);
		pulled++;
	}
	process.stderr.write(`Pulled ${pulled}, ${failed} failed.\n`);
	return failed ? 1 : 0;
}

/** Keep same-named actors from clobbering each other: suffix a short uuid slug. */
function uniqueDest(dest: string, uuid: string, used: Map<string, string>): string {
	if (used.get(dest) === uuid || !used.has(dest)) {
		used.set(dest, uuid);
		return dest;
	}
	const suffixed = dest.replace(/\.md$/, `-${uuid.split('.').pop()!.slice(0, 6)}.md`);
	used.set(suffixed, uuid);
	return suffixed;
}

/** Write/refresh a mirrored note: merge managed frontmatter + block, keep prose. */
function writePulledNote(dest: string, managed: Frontmatter, block: string): void {
	let data: Frontmatter = {};
	let content = '';
	if (existsSync(dest)) {
		const parsed = matter(readFileSync(dest, 'utf8'));
		data = parsed.data as Frontmatter;
		content = parsed.content;
	}
	const merged = { ...data, ...managed };
	const body = spliceManagedBlock(content, block);
	mkdirSync(dirname(dest), { recursive: true });
	writeFileSync(dest, matter.stringify(body, merged));
}

/** Filesystem-safe note name (Obsidian forbids these in filenames). */
function safeFileName(name: string): string {
	return name.replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim() || 'actor';
}

function mapFile(file: string, opts: Options, resolver: NoteResolver): Mapped | null {
	const path = resolve(file);
	if (!existsSync(path)) {
		logErr(file, ['file not found']);
		return null;
	}
	const { data: frontmatter, content: body } = matter(readFileSync(path, 'utf8'));
	const systemId = opts.system ?? (frontmatter['system'] as string) ?? (frontmatter['fu-system'] as string) ?? 'projectfu';
	const stem = basename(file, extname(file));
	// Stable id for idempotent create-or-update: explicit frontmatter `id`, else
	// the note's path relative to the vault.
	const vaultRoot = resolve(opts.vault ?? process.cwd());
	const rel = relative(vaultRoot, path).replace(/\.[^.]+$/, '');
	const vaultId = (frontmatter['id'] as string) ?? slugify(rel.startsWith('..') ? stem : rel);
	return { stem, vaultId, result: mapNote({ systemId, frontmatter, body, vaultId, name: stem, resolve: resolver }) };
}

function emit(m: Mapped, opts: Options, many: boolean): boolean {
	if (m.result.skipped) {
		process.stderr.write(`  – skipped ${m.stem} (no fu-type)\n`);
		return true;
	}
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

// --- inputs & link resolution ---------------------------------------------

function expandInputs(inputs: string[]): string[] {
	const out: string[] = [];
	for (const p of inputs) {
		const abs = resolve(p);
		if (existsSync(abs) && statSync(abs).isDirectory()) out.push(...walkMd(abs));
		else out.push(abs);
	}
	return [...new Set(out)];
}

function walkMd(dir: string): string[] {
	const out: string[] = [];
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		if (e.name.startsWith('.')) continue;
		const full = join(dir, e.name);
		if (e.isDirectory()) out.push(...walkMd(full));
		else if (e.isFile() && extname(e.name) === '.md') out.push(full);
	}
	return out.sort();
}

/** Resolve `[[Note]]` / `[[folder/Note]]` against the vault (basename or path). */
function buildResolver(vaultRoot: string): NoteResolver {
	const byPath = new Map<string, string>();
	const byBase = new Map<string, string>();
	if (existsSync(vaultRoot) && statSync(vaultRoot).isDirectory()) {
		for (const file of walkMd(vaultRoot)) {
			const rel = relative(vaultRoot, file).replace(/\.md$/i, '').split(sep).join('/');
			byPath.set(rel, file);
			const base = basename(file, '.md');
			if (!byBase.has(base)) byBase.set(base, file);
		}
	}
	return (target: string): ResolvedNote | null => {
		const norm = target.replace(/\.md$/i, '').replace(/\\/g, '/').replace(/^\.?\//, '');
		const file = byPath.get(norm) ?? byBase.get(norm.split('/').pop() ?? norm);
		if (!file || !existsSync(file)) return null;
		const { data, content } = matter(readFileSync(file, 'utf8'));
		return { name: basename(file, '.md'), frontmatter: data as Frontmatter, body: content };
	};
}

// --- misc ------------------------------------------------------------------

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
