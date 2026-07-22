// Obsidian front-end. It does no mapping itself: it pulls parsed frontmatter
// from app.metadataCache and hands it to the same `core` mapper the CLI uses,
// then pushes via the shared `transport` RelayClient (wrapping Obsidian's
// requestUrl so relay calls aren't blocked by CORS). `[[attack]]` links are
// pre-resolved via metadataCache into the sync NoteResolver core expects.
//
// One vault (per game system) can target several Foundry *worlds*: each world
// is a { name, folder, clientId, pack } on one shared relay. A note's target
// world is inferred from which world folder it lives under; "Push to world…"
// overrides that, so the same note can be copied between worlds or pushed from
// a shared Library into any world.
import type { App, TAbstractFile } from 'obsidian';
import { FuzzySuggestModal, Menu, Notice, Plugin, PluginSettingTab, Setting, TFile, TFolder, normalizePath, requestUrl } from 'obsidian';
import type { FoundryDocument, Frontmatter, JournalSource, MapResult, NoteResolver, ResolvedNote } from '../src/core/index.ts';
import { buildJournalEntry, mapNote, parseWikiLink, renderNote, slugify, spliceManagedBlock } from '../src/core/index.ts';
import type { FolderTarget, RelayConfig } from '../src/transport/index.ts';
import { RelayClient, buildFolderPlan } from '../src/transport/index.ts';
import { worldForPath } from '../src/routing.ts';

interface WorldConfig {
	/** Display name shown in pickers. */
	name: string;
	/** Vault root folder for this world, e.g. "Worlds/Coastal Run". */
	folder: string;
	/** Connected Foundry world id (the relay's /clients lists these). */
	clientId: string;
	/** Optional default compendium pack id, e.g. world.my-bestiary. */
	pack?: string;
}

interface OtfSettings {
	relayUrl: string;
	apiKey: string;
	system: string;
	/** Foundry worlds this vault can target (all on the one shared relay). */
	worlds: WorldConfig[];
	/** Comma-separated actor subtypes to pull (character/party/stash/npc). */
	pullTypes: string;
	// --- legacy single-world fields, migrated into `worlds` on load ---
	clientId?: string;
	pack?: string;
	pullFolder?: string;
}

const DEFAULT_SETTINGS: OtfSettings = { relayUrl: '', apiKey: '', system: 'projectfu', worlds: [], pullTypes: 'character,party,stash' };

// Pulled actor notes bucket by subtype into these per-world subfolders.
const PULL_SUBFOLDER: Record<string, string> = { character: 'Characters', npc: 'NPCs', party: 'Parties', stash: 'Stashes' };

export default class OtfPlugin extends Plugin {
	settings: OtfSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addRibbonIcon('swords', 'Push note to Foundry', () => void this.pushActiveHere());
		this.addCommand({ id: 'push-active-note', name: 'Push active note to its world', callback: () => void this.pushActiveHere() });
		this.addCommand({ id: 'push-active-to-world', name: 'Push active note to world…', callback: () => void this.pushActiveToWorld() });
		this.addCommand({ id: 'push-active-to-compendium', name: 'Push active note to a compendium', callback: () => void this.pushActiveToCompendium() });
		this.addCommand({ id: 'copy-foundry-json', name: 'Copy Foundry JSON to clipboard', callback: () => void this.copyActive() });
		this.addCommand({
			id: 'push-current-folder',
			name: 'Push all notes in current folder to Foundry',
			callback: () => {
				const parent = this.app.workspace.getActiveFile()?.parent;
				if (parent) void this.pushFolder(parent);
				else new Notice('otf: no active note / folder.');
			},
		});
		this.addCommand({ id: 'pull-actors', name: 'Pull actors from a world', callback: () => void this.pullActors() });
		this.addCommand({ id: 'refresh-note', name: 'Refresh this note from Foundry', callback: () => void this.refreshActive() });

		// Folder right-click → push each note, push to a chosen world, or bundle into one journal.
		this.registerEvent(
			this.app.workspace.on('file-menu', (menu: Menu, file: TAbstractFile) => {
				if (file instanceof TFolder) {
					menu.addItem((item) => item.setTitle('Push folder to Foundry').setIcon('swords').onClick(() => void this.pushFolder(file)));
					menu.addItem((item) => item.setTitle('Push folder to world…').setIcon('swords').onClick(() => void this.pushFolder(file, true)));
					menu.addItem((item) => item.setTitle('Push folder as one Journal Entry').setIcon('book-open').onClick(() => void this.pushFolderAsJournal(file)));
				}
			}),
		);

		this.addSettingTab(new OtfSettingTab(this));
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		// Migrate a legacy single-world config into the worlds list.
		if (!this.settings.worlds?.length && this.settings.clientId) {
			this.settings.worlds = [{ name: 'Default world', folder: this.settings.pullFolder || 'Worlds/Default', clientId: this.settings.clientId, pack: this.settings.pack }];
			delete this.settings.clientId;
			delete this.settings.pack;
			delete this.settings.pullFolder;
			await this.saveSettings();
		}
		this.settings.worlds ??= [];
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	// --- world resolution ----------------------------------------------------

	/** The configured world whose folder contains `path` (longest prefix wins). */
	private worldForPath(path: string): WorldConfig | null {
		return worldForPath(this.settings.worlds, path);
	}

	/** Pick a world (auto if only one is configured). */
	private pickWorld(purpose: string): Promise<WorldConfig | null> {
		const worlds = this.settings.worlds.filter((w) => w.clientId);
		if (!worlds.length) {
			new Notice('otf: add a world (name + folder + client ID) in settings first.', 8000);
			return Promise.resolve(null);
		}
		if (worlds.length === 1) return Promise.resolve(worlds[0]!);
		return new Promise((resolve) => new WorldSuggestModal(this.app, worlds, purpose, resolve).open());
	}

	private relayConfigFor(world: WorldConfig): RelayConfig | null {
		const { relayUrl, apiKey } = this.settings;
		if (!relayUrl || !apiKey) {
			new Notice('otf: set the relay URL and API key in settings first.', 8000);
			return null;
		}
		return { baseUrl: relayUrl, apiKey, clientId: world.clientId };
	}

	// --- mapping -------------------------------------------------------------

	/** Map a single note with core (resolving its attack links first). */
	private async mapFile(file: TFile): Promise<MapResult> {
		const cache = this.app.metadataCache.getFileCache(file);
		const frontmatter = (cache?.frontmatter ?? {}) as Frontmatter;
		const body = await this.readBody(file);
		const systemId = (frontmatter['system'] as string) ?? this.settings.system;
		const vaultId = (frontmatter['id'] as string) ?? file.path.replace(/\.md$/, '');
		const resolve = await this.buildResolver(file, frontmatter);
		return mapNote({ systemId, frontmatter, body, vaultId, name: file.basename, resolve });
	}

	/** Pre-read the notes an actor's `attacks` link to, into a sync resolver. */
	private async buildResolver(file: TFile, frontmatter: Frontmatter): Promise<NoteResolver> {
		const map = new Map<string, ResolvedNote>();
		const attacks = frontmatter['attacks'];
		const targets = Array.isArray(attacks) ? attacks.filter((a): a is string => typeof a === 'string').map((a) => parseWikiLink(a).target) : [];
		for (const target of targets) {
			const dest = this.app.metadataCache.getFirstLinkpathDest(target, file.path);
			if (!dest) continue;
			const c = this.app.metadataCache.getFileCache(dest);
			map.set(target, { name: dest.basename, frontmatter: (c?.frontmatter ?? {}) as Frontmatter, body: await this.readBody(dest) });
		}
		return (t) => map.get(t) ?? null;
	}

	// --- push ----------------------------------------------------------------

	/** Push the active note to the world its folder belongs to. */
	async pushActiveHere(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) return void new Notice('otf: no active note.');
		const world = this.worldForPath(file.path);
		if (!world) return void new Notice(`otf: "${file.basename}" isn't under a world folder — use "Push to world…".`, 9000);
		await this.pushActiveTo(file, world);
	}

	/** Push the active note to any chosen world (cross-world copy / Library push). */
	async pushActiveToWorld(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) return void new Notice('otf: no active note.');
		const world = await this.pickWorld('Push to which world?');
		if (world) await this.pushActiveTo(file, world);
	}

	/** Push the active note into a world's compendium pack. */
	async pushActiveToCompendium(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) return void new Notice('otf: no active note.');
		const world = this.worldForPath(file.path) ?? (await this.pickWorld('Push to which world’s compendium?'));
		if (!world) return;
		if (!world.pack) return void new Notice(`otf: world "${world.name}" has no compendium pack set in settings.`, 8000);
		await this.pushActiveTo(file, world, world.pack);
	}

	private async pushActiveTo(file: TFile, world: WorldConfig, pack?: string): Promise<void> {
		const res = await this.mapFile(file);
		if (res.skipped) return void new Notice(`otf: "${file.basename}" has no fu-type — nothing to push.`);
		for (const w of res.warnings) new Notice(`⚠ ${file.basename}: ${w}`, 6000);
		if (!res.ok || !res.doc) return void new Notice(`otf: "${file.basename}" not pushable:\n• ${res.errors.join('\n• ')}`, 10000);
		const cfg = this.relayConfigFor(world);
		if (!cfg) return;
		const target = pack ? `${world.name} / ${pack}` : world.name;
		new Notice(`otf: pushing "${res.doc.name}" → ${target}…`);
		const r = await new RelayClient(cfg, requestUrlFetch).push(res.doc, { pack });
		if (r.ok) new Notice(`otf: pushed "${res.doc.name}" → ${world.name}${pack ? ` / ${pack}` : ''} (${r.documentClass}.${r.foundryId})`);
		else new Notice(`otf: push failed — ${r.error}`, 10000);
	}

	async pushFolder(folder: TFolder, choose = false): Promise<void> {
		const world = choose ? await this.pickWorld(`Push "${folder.name}" to which world?`) : this.worldForPath(folder.path);
		if (!world) return void (choose || new Notice(`otf: "${folder.name}" isn't under a world folder — use "Push folder to world…".`, 9000));
		const cfg = this.relayConfigFor(world);
		if (!cfg) return;
		const files = markdownFilesIn(folder);
		if (!files.length) return void new Notice(`otf: no notes in "${folder.name}".`);
		new Notice(`otf: pushing ${files.length} notes in "${folder.name}" → ${world.name}…`);
		const client = new RelayClient(cfg, requestUrlFetch);
		// Foundry folders mirror the vault subfolders, rooted at the pushed folder.
		const base = folder.parent && folder.parent.path && folder.parent.path !== '/' ? folder.parent.path + '/' : '';
		const targets: FolderTarget[] = [];
		let pushed = 0;
		let skipped = 0;
		let failed = 0;
		for (const file of files) {
			const res = await this.mapFile(file);
			if (res.skipped) {
				skipped++;
				continue;
			}
			if (!res.ok || !res.doc) {
				failed++;
				console.warn('otf: cannot map', file.path, res.errors);
				continue;
			}
			const r = await client.push(res.doc);
			if (r.ok) {
				pushed++;
				const dir = file.parent?.path ?? '';
				const rel = base && dir.startsWith(base) ? dir.slice(base.length) : dir;
				targets.push({ documentClass: r.documentClass, foundryId: r.foundryId, segments: rel ? rel.split('/') : [] });
			} else {
				failed++;
				console.warn('otf: push failed', file.path, r.error);
			}
		}
		// Recreate the folder tree in Foundry and file the docs into it.
		const { folders, assignments } = buildFolderPlan(targets);
		let folderNote = '';
		if (folders.length) {
			const org = await client.organizeFolders(folders, assignments);
			folderNote = org.ok ? ` · ${folders.length} folders` : ` · folders skipped (${org.error})`;
			if (!org.ok) console.warn('otf: organizeFolders failed', org.error);
		}
		new Notice(`otf "${folder.name}" → ${world.name}: ${pushed} pushed, ${skipped} skipped, ${failed} failed${folderNote}.` + (failed ? ' See console.' : ''), 9000);
	}

	/** Bundle every note in a folder into ONE multi-page JournalEntry. */
	async pushFolderAsJournal(folder: TFolder): Promise<void> {
		const world = this.worldForPath(folder.path) ?? (await this.pickWorld(`Push journal "${folder.name}" to which world?`));
		if (!world) return;
		const cfg = this.relayConfigFor(world);
		if (!cfg) return;
		const files = markdownFilesIn(folder);
		if (!files.length) return void new Notice(`otf: no notes in "${folder.name}".`);
		const sources: JournalSource[] = [];
		for (const file of files) sources.push({ name: file.basename, body: await this.readBody(file) });
		const res = buildJournalEntry({ name: folder.name, vaultId: slugify(`journal/${folder.name}`), sources });
		for (const w of res.warnings) new Notice(`⚠ ${folder.name}: ${w}`, 6000);
		if (!res.ok || !res.doc) return void new Notice(`otf: "${folder.name}" not pushable:\n• ${res.errors.join('\n• ')}`, 10000);
		new Notice(`otf: pushing journal "${folder.name}" (${sources.length} pages) → ${world.name}…`);
		const r = await new RelayClient(cfg, requestUrlFetch).push(res.doc);
		if (r.ok) new Notice(`otf: pushed journal "${folder.name}" → ${world.name} (${r.documentClass}.${r.foundryId})`);
		else new Notice(`otf: push failed — ${r.error}`, 10000);
	}

	async copyActive(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) return void new Notice('otf: no active note.');
		const res = await this.mapFile(file);
		if (!res.ok || !res.doc) return void new Notice(`otf: "${file.basename}" not mappable.`, 8000);
		await navigator.clipboard.writeText(JSON.stringify(res.doc, null, 2));
		new Notice(`otf: copied "${res.doc.name}" JSON to clipboard.`);
	}

	// --- pull (reverse: Foundry -> Obsidian) --------------------------------

	async pullActors(): Promise<void> {
		const world = await this.pickWorld('Pull actors from which world?');
		if (!world) return;
		const cfg = this.relayConfigFor(world);
		if (!cfg) return;
		const types = new Set(this.settings.pullTypes.split(',').map((s) => s.trim()).filter(Boolean));
		if (!types.size) return void new Notice('otf: set "Pull types" in settings (e.g. character,party,stash).', 8000);
		const client = new RelayClient(cfg, requestUrlFetch);
		new Notice(`otf: searching ${world.name} actors…`);
		const listed = await client.search('documentType:Actor');
		if (!listed.ok) return void new Notice(`otf: search failed — ${listed.error}`, 8000);
		const hits = listed.hits.filter((h) => types.has(h.subType));
		if (!hits.length) return void new Notice(`otf: no ${[...types].join('/')} actors in ${world.name}.`, 7000);
		const nameByUuid = new Map(listed.hits.map((h) => [h.uuid, h.name]));
		const resolveUuid = (uuid: string): string | undefined => nameByUuid.get(uuid);

		let pulled = 0;
		let failed = 0;
		for (const hit of hits) {
			try {
				if (await this.pullOne(client, hit.uuid, world, resolveUuid)) pulled++;
				else failed++;
			} catch (e) {
				failed++;
				console.warn('otf: pull failed', hit.name, e);
			}
		}
		new Notice(`otf: pulled ${pulled} from ${world.name}, ${failed} failed.` + (failed ? ' See console.' : ''), 9000);
	}

	async refreshActive(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) return void new Notice('otf: no active note.');
		const uuid = this.app.metadataCache.getFileCache(file)?.frontmatter?.['foundry-uuid'];
		if (typeof uuid !== 'string' || !uuid) return void new Notice('otf: this note has no "foundry-uuid" — pull it first.', 7000);
		const world = this.worldForPath(file.path) ?? (await this.pickWorld('Refresh from which world?'));
		if (!world) return;
		const cfg = this.relayConfigFor(world);
		if (!cfg) return;
		const got = await new RelayClient(cfg, requestUrlFetch).get(uuid);
		if (!got.ok || !got.data) return void new Notice(`otf: refresh failed — ${got.error ?? 'no data'}`, 8000);
		const r = renderNote({ systemId: this.settings.system, doc: got.data });
		if (!r.ok || !r.body || !r.frontmatter) return void new Notice(`otf: cannot render — ${r.errors.join('; ')}`, 8000);
		await this.writeManaged(file, r.frontmatter, r.body);
		new Notice(`otf: refreshed "${r.name}" from ${world.name}.`);
	}

	/** Fetch one actor, render it, and write/refresh its mirror note under the world folder. */
	private async pullOne(client: RelayClient, uuid: string, world: WorldConfig, resolveUuid: (uuid: string) => string | undefined): Promise<boolean> {
		const got = await client.get(uuid);
		if (!got.ok || !got.data) {
			console.warn('otf: get failed', uuid, got.error);
			return false;
		}
		const r = renderNote({ systemId: this.settings.system, doc: got.data, resolveUuid });
		if (!r.ok || !r.body || !r.frontmatter) {
			console.warn('otf: render failed', uuid, r.errors);
			return false;
		}
		const sub = PULL_SUBFOLDER[r.subType ?? ''] ?? `${(r.subType ?? 'actor')}s`;
		const folder = normalizePath(`${world.folder}/${sub}`);
		await this.ensureFolder(folder);
		const path = normalizePath(`${folder}/${safeFileName(r.name ?? 'actor')}.md`);
		const existing = this.app.vault.getAbstractFileByPath(path);
		const file = existing instanceof TFile ? existing : await this.app.vault.create(path, spliceManagedBlock('', r.body));
		await this.writeManaged(file, r.frontmatter, r.body);
		return true;
	}

	// --- file helpers --------------------------------------------------------

	/** A note's markdown body with its frontmatter stripped. */
	private async readBody(file: TFile): Promise<string> {
		const content = await this.app.vault.cachedRead(file);
		const end = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end?.offset ?? 0;
		return content.slice(end).replace(/^\s+/, '');
	}

	/** Refresh a note's managed block + our frontmatter keys; preserve the rest. */
	private async writeManaged(file: TFile, managed: Frontmatter, block: string): Promise<void> {
		const content = await this.app.vault.read(file);
		await this.app.vault.modify(file, spliceManagedBlock(content, block));
		await this.app.fileManager.processFrontMatter(file, (fm) => Object.assign(fm, managed));
	}

	private async ensureFolder(path: string): Promise<void> {
		let cur = '';
		for (const part of path.split('/')) {
			cur = cur ? `${cur}/${part}` : part;
			if (!this.app.vault.getAbstractFileByPath(cur)) {
				try {
					await this.app.vault.createFolder(cur);
				} catch {
					// already created concurrently — ignore
				}
			}
		}
	}
}

/** Filesystem-safe note name (Obsidian forbids these in filenames). */
function safeFileName(name: string): string {
	return name.replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim() || 'actor';
}

function markdownFilesIn(folder: TFolder): TFile[] {
	const out: TFile[] = [];
	const walk = (f: TFolder): void => {
		for (const child of f.children) {
			if (child instanceof TFolder) walk(child);
			else if ((child as TFile).extension === 'md') out.push(child as TFile);
		}
	};
	walk(folder);
	return out;
}

/** Adapt Obsidian's requestUrl to the transport's fetch-like contract. */
const requestUrlFetch = async (url: string, init?: RequestInit): Promise<Response> => {
	const res = await requestUrl({
		url,
		method: init?.method ?? 'GET',
		headers: (init?.headers as Record<string, string>) ?? undefined,
		body: (init?.body as string) ?? undefined,
		throw: false,
	});
	return new Response(res.text, { status: res.status, headers: { 'Content-Type': 'application/json' } });
};

/** Quick-pick over configured worlds (for cross-world push / pull). */
class WorldSuggestModal extends FuzzySuggestModal<WorldConfig> {
	#picked = false;
	readonly #worlds: WorldConfig[];
	readonly #onPick: (w: WorldConfig | null) => void;

	constructor(app: App, worlds: WorldConfig[], placeholder: string, onPick: (w: WorldConfig | null) => void) {
		super(app);
		this.#worlds = worlds;
		this.#onPick = onPick;
		this.setPlaceholder(placeholder);
	}
	getItems(): WorldConfig[] {
		return this.#worlds;
	}
	getItemText(w: WorldConfig): string {
		return `${w.name}  (${w.folder})`;
	}
	onChooseItem(w: WorldConfig): void {
		this.#picked = true;
		this.#onPick(w);
	}
	onClose(): void {
		// Dismissed without choosing → resolve the picker Promise with null.
		if (!this.#picked) this.#onPick(null);
	}
}

class OtfSettingTab extends PluginSettingTab {
	private readonly plugin: OtfPlugin;

	constructor(plugin: OtfPlugin) {
		super(plugin.app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl).setName('Relay').setHeading();
		new Setting(containerEl)
			.setName('Relay URL')
			.setDesc('Your self-hosted ThreeHats REST API relay, e.g. http://host:3010')
			.addText((t) =>
				t.setPlaceholder('http://host:3010').setValue(this.plugin.settings.relayUrl).onChange(async (v) => {
					this.plugin.settings.relayUrl = v.trim();
					await this.plugin.saveSettings();
				}),
			);
		new Setting(containerEl)
			.setName('API key')
			.setDesc('From the relay dashboard. Shared by all worlds on this relay.')
			.addText((t) => {
				t.setValue(this.plugin.settings.apiKey).onChange(async (v) => {
					this.plugin.settings.apiKey = v.trim();
					await this.plugin.saveSettings();
				});
				t.inputEl.type = 'password';
			});
		new Setting(containerEl)
			.setName('System')
			.setDesc('Foundry system id used when a note has no "system" frontmatter.')
			.addText((t) =>
				t.setValue(this.plugin.settings.system).onChange(async (v) => {
					this.plugin.settings.system = v.trim() || 'projectfu';
					await this.plugin.saveSettings();
				}),
			);
		new Setting(containerEl)
			.setName('Pull types')
			.setDesc('Actor subtypes "Pull actors" imports (comma-separated).')
			.addText((t) =>
				t.setValue(this.plugin.settings.pullTypes).onChange(async (v) => {
					this.plugin.settings.pullTypes = v.trim() || 'character,party,stash';
					await this.plugin.saveSettings();
				}),
			);
		new Setting(containerEl)
			.setName('Test relay')
			.setDesc('List worlds connected to the relay (to find each Client ID).')
			.addButton((b) => b.setButtonText('Test').onClick(() => void this.testRelay()));

		new Setting(containerEl).setName('Worlds').setHeading();
		containerEl.createEl('p', { text: 'Each world = a folder in this vault + a connected Foundry world. A note pushes to the world whose folder it lives under; "Push to world…" targets any of them.', cls: 'setting-item-description' });

		this.plugin.settings.worlds.forEach((world, i) => this.renderWorld(containerEl, world, i));

		new Setting(containerEl).addButton((b) =>
			b
				.setButtonText('+ Add world')
				.setCta()
				.onClick(async () => {
					this.plugin.settings.worlds.push({ name: 'New world', folder: 'Worlds/New world', clientId: '', pack: '' });
					await this.plugin.saveSettings();
					this.display();
				}),
		);
	}

	private renderWorld(containerEl: HTMLElement, world: WorldConfig, i: number): void {
		const row = new Setting(containerEl).setName(world.name || `World ${i + 1}`).setClass('otf-world-row');
		row.addText((t) =>
			t.setPlaceholder('Name').setValue(world.name).onChange(async (v) => {
				world.name = v;
				await this.plugin.saveSettings();
			}),
		);
		row.addText((t) =>
			t.setPlaceholder('Vault folder').setValue(world.folder).onChange(async (v) => {
				world.folder = v.trim().replace(/^\/+|\/+$/g, '');
				await this.plugin.saveSettings();
			}),
		);
		row.addText((t) =>
			t.setPlaceholder('Client ID').setValue(world.clientId).onChange(async (v) => {
				world.clientId = v.trim();
				await this.plugin.saveSettings();
			}),
		);
		row.addText((t) =>
			t.setPlaceholder('Compendium (optional)').setValue(world.pack ?? '').onChange(async (v) => {
				world.pack = v.trim();
				await this.plugin.saveSettings();
			}),
		);
		row.addExtraButton((b) =>
			b.setIcon('trash').setTooltip('Remove world').onClick(async () => {
				this.plugin.settings.worlds.splice(i, 1);
				await this.plugin.saveSettings();
				this.display();
			}),
		);
	}

	private async testRelay(): Promise<void> {
		const { relayUrl, apiKey } = this.plugin.settings;
		if (!relayUrl || !apiKey) return void new Notice('otf: set relay URL and API key first.');
		try {
			const res = await requestUrl({ url: `${relayUrl.replace(/\/+$/, '')}/clients`, headers: { 'x-api-key': apiKey }, throw: false });
			if (res.status !== 200) return void new Notice(`otf: relay returned ${res.status}.`);
			const clients = (res.json?.clients ?? []) as Array<{ clientId: string; worldTitle?: string }>;
			if (!clients.length) new Notice('otf: relay reachable, but no worlds connected.', 8000);
			else new Notice('otf: connected worlds —\n' + clients.map((c) => `${c.worldTitle ?? '?'} → ${c.clientId}`).join('\n'), 12000);
		} catch (e) {
			new Notice(`otf: ${e instanceof Error ? e.message : String(e)}`);
		}
	}
}
