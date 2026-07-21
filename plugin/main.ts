// Obsidian front-end. It does no mapping itself: it pulls parsed frontmatter
// from app.metadataCache and hands it to the same `core` mapper the CLI uses,
// then pushes via the shared `transport` RelayClient (wrapping Obsidian's
// requestUrl so relay calls aren't blocked by CORS). `[[attack]]` links are
// pre-resolved via metadataCache into the sync NoteResolver core expects.
import type { TAbstractFile, TFile } from 'obsidian';
import { Menu, Notice, Plugin, PluginSettingTab, Setting, TFolder, requestUrl } from 'obsidian';
import type { FoundryDocument, Frontmatter, MapResult, NoteResolver, ResolvedNote } from '../src/core/index.ts';
import { mapNote, parseWikiLink } from '../src/core/index.ts';
import type { RelayConfig } from '../src/transport/index.ts';
import { RelayClient } from '../src/transport/index.ts';

interface OtfSettings {
	relayUrl: string;
	apiKey: string;
	clientId: string;
	system: string;
}

const DEFAULT_SETTINGS: OtfSettings = { relayUrl: '', apiKey: '', clientId: '', system: 'projectfu' };

export default class OtfPlugin extends Plugin {
	settings: OtfSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addRibbonIcon('swords', 'Push note to Foundry', () => void this.pushActive());
		this.addCommand({ id: 'push-active-note', name: 'Push active note to Foundry', callback: () => void this.pushActive() });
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

		// Folder right-click → Push folder to Foundry.
		this.registerEvent(
			this.app.workspace.on('file-menu', (menu: Menu, file: TAbstractFile) => {
				if (file instanceof TFolder) {
					menu.addItem((item) => item.setTitle('Push folder to Foundry').setIcon('swords').onClick(() => void this.pushFolder(file)));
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

	async pushActive(): Promise<void> {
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
		new Notice(`otf: pushing "${res.doc.name}"…`);
		const r = await new RelayClient(cfg, requestUrlFetch).push(res.doc);
		if (r.ok) new Notice(`otf: pushed "${res.doc.name}" → ${r.documentClass}.${r.foundryId}`);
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

	relayConfig(): RelayConfig | null {
		const { relayUrl, apiKey, clientId } = this.settings;
		if (!relayUrl || !apiKey || !clientId) return null;
		return { baseUrl: relayUrl, apiKey, clientId };
	}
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
