// Obsidian front-end. It does no mapping itself: it pulls parsed frontmatter
// from app.metadataCache and hands it to the same `core` mapper the CLI uses,
// then pushes via the shared `transport` RelayClient (wrapping Obsidian's
// requestUrl so relay calls aren't blocked by CORS). `[[attack]]` links are
// pre-resolved via metadataCache into the sync NoteResolver core expects.
import type { TAbstractFile } from 'obsidian';
import { Menu, Notice, Plugin, PluginSettingTab, Setting, TFile, TFolder, normalizePath, requestUrl } from 'obsidian';
import type { FoundryDocument, Frontmatter, JournalSource, MapResult, NoteResolver, ResolvedNote } from '../src/core/index.ts';
import { buildJournalEntry, mapNote, parseWikiLink, renderNote, slugify, spliceManagedBlock } from '../src/core/index.ts';
import type { RelayConfig } from '../src/transport/index.ts';
import { RelayClient } from '../src/transport/index.ts';

interface OtfSettings {
	relayUrl: string;
	apiKey: string;
	clientId: string;
	system: string;
	/** Vault folder that mirrored (pulled) actor notes are written under. */
	pullFolder: string;
	/** Comma-separated actor subtypes to pull (character/party/stash/npc). */
	pullTypes: string;
	/** Compendium pack id for "Push note to compendium" (e.g. world.my-bestiary). */
	pack: string;
}

const DEFAULT_SETTINGS: OtfSettings = { relayUrl: '', apiKey: '', clientId: '', system: 'projectfu', pullFolder: 'Actors', pullTypes: 'character,party,stash', pack: '' };

export default class OtfPlugin extends Plugin {
	settings: OtfSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addRibbonIcon('swords', 'Push note to Foundry', () => void this.pushActive());
		this.addCommand({ id: 'push-active-note', name: 'Push active note to Foundry', callback: () => void this.pushActive() });
		this.addCommand({
			id: 'push-active-to-compendium',
			name: 'Push active note to compendium (from settings)',
			callback: () => {
				if (this.settings.pack) void this.pushActive(this.settings.pack);
				else new Notice('otf: set a "Compendium pack" in settings first.', 8000);
			},
		});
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
		this.addCommand({ id: 'pull-actors', name: 'Pull actors from Foundry', callback: () => void this.pullActors() });
		this.addCommand({ id: 'refresh-note', name: 'Refresh this note from Foundry', callback: () => void this.refreshActive() });

		// Folder right-click → push each note, or bundle the folder into one journal.
		this.registerEvent(
			this.app.workspace.on('file-menu', (menu: Menu, file: TAbstractFile) => {
				if (file instanceof TFolder) {
					menu.addItem((item) => item.setTitle('Push folder to Foundry').setIcon('swords').onClick(() => void this.pushFolder(file)));
					menu.addItem((item) => item.setTitle('Push folder as one Journal Entry').setIcon('book-open').onClick(() => void this.pushFolderAsJournal(file)));
				}
			}),
		);

		this.addSettingTab(new OtfSettingTab(this));
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/** Map a single note with core (resolving its attack links first). */
	private async mapFile(file: TFile): Promise<MapResult> {
		const cache = this.app.metadataCache.getFileCache(file);
		const frontmatter = (cache?.frontmatter ?? {}) as Frontmatter;
		const content = await this.app.vault.cachedRead(file);
		const end = cache?.frontmatterPosition?.end?.offset ?? 0;
		const body = content.slice(end).replace(/^\s+/, '');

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
			const raw = await this.app.vault.cachedRead(dest);
			const end = c?.frontmatterPosition?.end?.offset ?? 0;
			map.set(target, { name: dest.basename, frontmatter: (c?.frontmatter ?? {}) as Frontmatter, body: raw.slice(end).replace(/^\s+/, '') });
		}
		return (t) => map.get(t) ?? null;
	}

	async pushActive(pack?: string): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			new Notice('otf: no active note.');
			return;
		}
		const res = await this.mapFile(file);
		if (res.skipped) {
			new Notice(`otf: "${file.basename}" has no fu-type — nothing to push.`);
			return;
		}
		for (const w of res.warnings) new Notice(`⚠ ${file.basename}: ${w}`, 6000);
		if (!res.ok || !res.doc) {
			new Notice(`otf: "${file.basename}" not pushable:\n• ${res.errors.join('\n• ')}`, 10000);
			return;
		}
		const cfg = this.relayConfig();
		if (!cfg) {
			new Notice('otf: set relay URL, API key, and client ID in settings first.', 8000);
			return;
		}
		new Notice(`otf: pushing "${res.doc.name}"${pack ? ` to ${pack}` : ''}…`);
		const r = await new RelayClient(cfg, requestUrlFetch).push(res.doc, { pack });
		if (r.ok) new Notice(`otf: pushed "${res.doc.name}" → ${r.documentClass}.${r.foundryId}${pack ? ` in ${pack}` : ''}`);
		else new Notice(`otf: push failed — ${r.error}`, 10000);
	}

	async pushFolder(folder: TFolder): Promise<void> {
		const cfg = this.relayConfig();
		if (!cfg) {
			new Notice('otf: set relay URL, API key, and client ID in settings first.', 8000);
			return;
		}
		const files = markdownFilesIn(folder);
		if (!files.length) {
			new Notice(`otf: no notes in "${folder.name}".`);
			return;
		}
		new Notice(`otf: pushing ${files.length} notes in "${folder.name}"…`);
		const client = new RelayClient(cfg, requestUrlFetch);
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
			if (r.ok) pushed++;
			else {
				failed++;
				console.warn('otf: push failed', file.path, r.error);
			}
		}
		new Notice(`otf "${folder.name}": ${pushed} pushed, ${skipped} skipped, ${failed} failed.` + (failed ? ' See console for details.' : ''), 9000);
	}

	/** Bundle every note in a folder into ONE multi-page JournalEntry. */
	async pushFolderAsJournal(folder: TFolder): Promise<void> {
		const cfg = this.relayConfig();
		if (!cfg) {
			new Notice('otf: set relay URL, API key, and client ID in settings first.', 8000);
			return;
		}
		const files = markdownFilesIn(folder);
		if (!files.length) {
			new Notice(`otf: no notes in "${folder.name}".`);
			return;
		}
		const sources: JournalSource[] = [];
		for (const file of files) sources.push({ name: file.basename, body: await this.readBody(file) });
		const res = buildJournalEntry({ name: folder.name, vaultId: slugify(`journal/${folder.name}`), sources });
		for (const w of res.warnings) new Notice(`⚠ ${folder.name}: ${w}`, 6000);
		if (!res.ok || !res.doc) {
			new Notice(`otf: "${folder.name}" not pushable:\n• ${res.errors.join('\n• ')}`, 10000);
			return;
		}
		new Notice(`otf: pushing journal "${folder.name}" (${sources.length} pages)…`);
		const r = await new RelayClient(cfg, requestUrlFetch).push(res.doc);
		if (r.ok) new Notice(`otf: pushed journal "${folder.name}" → ${r.documentClass}.${r.foundryId}`);
		else new Notice(`otf: push failed — ${r.error}`, 10000);
	}

	/** A note's markdown body with its frontmatter stripped. */
	private async readBody(file: TFile): Promise<string> {
		const content = await this.app.vault.cachedRead(file);
		const end = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end?.offset ?? 0;
		return content.slice(end).replace(/^\s+/, '');
	}

	async copyActive(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			new Notice('otf: no active note.');
			return;
		}
		const res = await this.mapFile(file);
		if (!res.ok || !res.doc) {
			new Notice(`otf: "${file.basename}" not mappable.`, 8000);
			return;
		}
		await navigator.clipboard.writeText(JSON.stringify(res.doc, null, 2));
		new Notice(`otf: copied "${res.doc.name}" JSON to clipboard.`);
	}

	// --- pull (reverse: Foundry -> Obsidian) --------------------------------

	async pullActors(): Promise<void> {
		const cfg = this.relayConfig();
		if (!cfg) {
			new Notice('otf: set relay URL, API key, and client ID in settings first.', 8000);
			return;
		}
		const types = new Set(this.settings.pullTypes.split(',').map((s) => s.trim()).filter(Boolean));
		if (!types.size) {
			new Notice('otf: set "Pull types" in settings (e.g. character,party,stash).', 8000);
			return;
		}
		const client = new RelayClient(cfg, requestUrlFetch);
		new Notice('otf: searching Foundry actors…');
		const listed = await client.search('documentType:Actor');
		if (!listed.ok) {
			new Notice(`otf: search failed — ${listed.error}`, 8000);
			return;
		}
		const hits = listed.hits.filter((h) => types.has(h.subType));
		if (!hits.length) {
			new Notice(`otf: no ${[...types].join('/')} actors in Foundry.`, 7000);
			return;
		}
		// uuid -> name over ALL actors, so party members resolve to [[links]].
		const nameByUuid = new Map(listed.hits.map((h) => [h.uuid, h.name]));
		const resolveUuid = (uuid: string): string | undefined => nameByUuid.get(uuid);

		let pulled = 0;
		let failed = 0;
		for (const hit of hits) {
			try {
				if (await this.pullOne(client, hit.uuid, resolveUuid)) pulled++;
				else failed++;
			} catch (e) {
				failed++;
				console.warn('otf: pull failed', hit.name, e);
			}
		}
		new Notice(`otf: pulled ${pulled}, ${failed} failed.` + (failed ? ' See console.' : ''), 9000);
	}

	async refreshActive(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			new Notice('otf: no active note.');
			return;
		}
		const uuid = this.app.metadataCache.getFileCache(file)?.frontmatter?.['foundry-uuid'];
		if (typeof uuid !== 'string' || !uuid) {
			new Notice('otf: this note has no "foundry-uuid" — pull it first.', 7000);
			return;
		}
		const cfg = this.relayConfig();
		if (!cfg) {
			new Notice('otf: set relay URL, API key, and client ID in settings first.', 8000);
			return;
		}
		const got = await new RelayClient(cfg, requestUrlFetch).get(uuid);
		if (!got.ok || !got.data) {
			new Notice(`otf: refresh failed — ${got.error ?? 'no data'}`, 8000);
			return;
		}
		const r = renderNote({ systemId: this.settings.system, doc: got.data });
		if (!r.ok || !r.body || !r.frontmatter) {
			new Notice(`otf: cannot render — ${r.errors.join('; ')}`, 8000);
			return;
		}
		await this.writeManaged(file, r.frontmatter, r.body);
		new Notice(`otf: refreshed "${r.name}" from Foundry.`);
	}

	/** Fetch one actor, render it, and write/refresh its mirror note. */
	private async pullOne(client: RelayClient, uuid: string, resolveUuid: (uuid: string) => string | undefined): Promise<boolean> {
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
		const folder = normalizePath(`${this.settings.pullFolder}/${r.subType}`);
		await this.ensureFolder(folder);
		const path = normalizePath(`${folder}/${safeFileName(r.name ?? 'actor')}.md`);
		const existing = this.app.vault.getAbstractFileByPath(path);
		const file = existing instanceof TFile ? existing : await this.app.vault.create(path, spliceManagedBlock('', r.body));
		await this.writeManaged(file, r.frontmatter, r.body);
		return true;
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

	relayConfig(): RelayConfig | null {
		const { relayUrl, apiKey, clientId } = this.settings;
		if (!relayUrl || !apiKey || !clientId) return null;
		return { baseUrl: relayUrl, apiKey, clientId };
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

class OtfSettingTab extends PluginSettingTab {
	private readonly plugin: OtfPlugin;

	constructor(plugin: OtfPlugin) {
		super(plugin.app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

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
			.setDesc('From the relay dashboard.')
			.addText((t) => {
				t.setValue(this.plugin.settings.apiKey).onChange(async (v) => {
					this.plugin.settings.apiKey = v.trim();
					await this.plugin.saveSettings();
				});
				t.inputEl.type = 'password';
			});

		new Setting(containerEl)
			.setName('Client ID')
			.setDesc('Connected world id. Use "Test relay" to list connected worlds.')
			.addText((t) =>
				t.setValue(this.plugin.settings.clientId).onChange(async (v) => {
					this.plugin.settings.clientId = v.trim();
					await this.plugin.saveSettings();
				}),
			);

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
			.setName('Pull folder')
			.setDesc('Vault folder that pulled actor notes are mirrored under (as <folder>/<type>/<name>.md).')
			.addText((t) =>
				t.setValue(this.plugin.settings.pullFolder).onChange(async (v) => {
					this.plugin.settings.pullFolder = v.trim().replace(/^\/+|\/+$/g, '') || 'Actors';
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Pull types')
			.setDesc('Actor subtypes "Pull actors from Foundry" imports (comma-separated). character/party/stash are read-only mirrors.')
			.addText((t) =>
				t.setValue(this.plugin.settings.pullTypes).onChange(async (v) => {
					this.plugin.settings.pullTypes = v.trim() || 'character,party,stash';
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Compendium pack')
			.setDesc('Pack id for "Push note to compendium" (e.g. world.my-bestiary). Requires execute-js enabled in the REST API module.')
			.addText((t) =>
				t.setPlaceholder('world.my-bestiary').setValue(this.plugin.settings.pack).onChange(async (v) => {
					this.plugin.settings.pack = v.trim();
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Test relay')
			.setDesc('List worlds connected to the relay (to find your Client ID).')
			.addButton((b) => b.setButtonText('Test').onClick(() => void this.testRelay()));
	}

	private async testRelay(): Promise<void> {
		const { relayUrl, apiKey } = this.plugin.settings;
		if (!relayUrl || !apiKey) {
			new Notice('otf: set relay URL and API key first.');
			return;
		}
		try {
			const res = await requestUrl({ url: `${relayUrl.replace(/\/+$/, '')}/clients`, headers: { 'x-api-key': apiKey }, throw: false });
			if (res.status !== 200) {
				new Notice(`otf: relay returned ${res.status}.`);
				return;
			}
			const clients = (res.json?.clients ?? []) as Array<{ clientId: string; worldTitle?: string }>;
			if (!clients.length) new Notice('otf: relay reachable, but no worlds connected.', 8000);
			else new Notice('otf: connected worlds —\n' + clients.map((c) => `${c.worldTitle ?? '?'} → ${c.clientId}`).join('\n'), 12000);
		} catch (e) {
			new Notice(`otf: ${e instanceof Error ? e.message : String(e)}`);
		}
	}
}
