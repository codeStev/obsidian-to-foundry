// Client for the ThreeHats foundryvtt-rest-api relay. Self-host it on the
// tailnet next to Foundry (ROADMAP.md Phase 2). Auth is an `x-api-key` header;
// the target world is selected with the `clientId` query param.
//
// We push with the entity /create endpoint using keepId+override and a
// deterministic _id, so each push upserts by vaultId in a single call.
import type { FoundryDocument } from '../core/index.ts';
import { MODULE_FLAG } from '../core/index.ts';
import type { FolderAssignment, FolderSpec } from './folders.ts';
import { stableFoundryId } from './foundry-id.ts';

export interface RelayConfig {
	/** Relay base URL, e.g. http://foundry-host:3011 (or your tailnet relay). */
	baseUrl: string;
	apiKey: string;
	/** Id of the connected Foundry world (the relay's /clients lists these). */
	clientId: string;
}

export interface PushResult {
	ok: boolean;
	vaultId: string;
	foundryId: string;
	/** The Foundry collection targeted ("Actor" | "Item"). */
	documentClass: string;
	status: number;
	body?: unknown;
	error?: string;
}

/** One row from a /search listing (a document reference, not its full data). */
export interface SearchHit {
	name: string;
	uuid: string;
	/** Actor subtype: character | npc | party | stash (Item subtype for items). */
	subType: string;
	documentType: string;
	folder: string | null;
	icon?: string;
}

export interface SearchResult {
	ok: boolean;
	hits: SearchHit[];
	status: number;
	error?: string;
}

export interface GetResult {
	ok: boolean;
	/** The full source document (Foundry returns stored, not derived, data). */
	data?: Record<string, unknown>;
	status: number;
	error?: string;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class RelayClient {
	readonly #config: RelayConfig;
	readonly #fetch: FetchLike;

	constructor(config: RelayConfig, fetchImpl: FetchLike = fetch) {
		this.#config = config;
		this.#fetch = fetchImpl;
	}

	/**
	 * Idempotent upsert of a document (Actor/Item/JournalEntry) keyed on vaultId.
	 * With `opts.pack`, the document is upserted into that compendium instead of
	 * the world (via /execute-js — the relay's /create can't target a pack).
	 */
	async push(doc: FoundryDocument, opts?: { pack?: string }): Promise<PushResult> {
		if (opts?.pack) return this.#pushToPack(doc, opts.pack);

		const info = (doc.flags as Record<string, { vaultId?: string; documentClass?: string }> | undefined)?.[MODULE_FLAG];
		const vaultId = info?.vaultId ?? '';
		const entityType = info?.documentClass ?? 'Actor';
		const foundryId = stableFoundryId(vaultId);

		// The relay's create+override APPENDS embedded documents (an actor's items,
		// a journal's pages) rather than replacing them, so re-pushing would
		// accumulate duplicates. When the doc carries embedded docs, delete the
		// prior copy first (the note is the source of truth); the deterministic id
		// keeps the uuid stable across the delete.
		const hasEmbedded = (doc.items?.length ?? 0) > 0 || (doc.pages?.length ?? 0) > 0;
		if (hasEmbedded) await this.#deleteIfPresent(`${entityType}.${foundryId}`);

		const payload = {
			entityType,
			keepId: true,
			override: true,
			data: { ...doc, _id: foundryId },
		};

		try {
			const res = await this.#fetch(this.#url('create'), {
				method: 'POST',
				headers: { 'x-api-key': this.#config.apiKey, 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
			});
			const body = await res.json().catch(() => undefined);
			return { ok: res.ok, vaultId, foundryId, documentClass: entityType, status: res.status, body, error: res.ok ? undefined : bodyError(body, res.status) };
		} catch (err) {
			return { ok: false, vaultId, foundryId, documentClass: entityType, status: 0, error: err instanceof Error ? err.message : String(err) };
		}
	}

	/**
	 * Mirror a vault folder structure into Foundry: create the Folder chain and
	 * assign already-pushed docs into their folders. The relay's /create ignores
	 * a doc's `folder` field, so this runs Foundry-side via /execute-js (which
	 * the GM must have enabled). Returns ok=false with the relay's message if not.
	 */
	async organizeFolders(folders: FolderSpec[], assignments: FolderAssignment[]): Promise<{ ok: boolean; error?: string }> {
		if (!folders.length && !assignments.length) return { ok: true };
		const script = folderScript(folders, assignments);
		try {
			const res = await this.#fetch(this.#url('execute-js'), {
				method: 'POST',
				headers: { 'x-api-key': this.#config.apiKey, 'Content-Type': 'application/json' },
				body: JSON.stringify({ script }),
			});
			const body = (await res.json().catch(() => undefined)) as { success?: boolean; error?: string } | undefined;
			const ok = res.ok && body?.success !== false;
			return { ok, error: ok ? undefined : body?.error ?? `relay responded ${res.status}` };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : String(err) };
		}
	}

	/** Best-effort delete (ignores "not found") so a re-push starts from a clean doc. */
	async #deleteIfPresent(uuid: string): Promise<void> {
		try {
			await this.#fetch(`${this.#url('delete')}&uuid=${encodeURIComponent(uuid)}`, { method: 'DELETE', headers: { 'x-api-key': this.#config.apiKey } });
		} catch {
			// no prior copy, or delete unsupported — the create still runs
		}
	}

	/**
	 * Upsert a document into a compendium pack. The relay's /create only targets
	 * the world, so this runs a small idempotent script via /execute-js:
	 * delete-by-id (clears stale embedded docs), then create with keepId in the
	 * pack. Requires the GM to enable "execute-js" in the REST API module.
	 */
	async #pushToPack(doc: FoundryDocument, pack: string): Promise<PushResult> {
		const info = (doc.flags as Record<string, { vaultId?: string; documentClass?: string }> | undefined)?.[MODULE_FLAG];
		const vaultId = info?.vaultId ?? '';
		const entityType = info?.documentClass ?? 'Actor';
		const foundryId = stableFoundryId(vaultId);
		const data = { ...doc, _id: foundryId };
		const script = packUpsertScript(entityType, pack, foundryId, data);

		try {
			const res = await this.#fetch(this.#url('execute-js'), {
				method: 'POST',
				headers: { 'x-api-key': this.#config.apiKey, 'Content-Type': 'application/json' },
				body: JSON.stringify({ script }),
			});
			const body = (await res.json().catch(() => undefined)) as { success?: boolean; error?: string; result?: unknown } | undefined;
			const ok = res.ok && body?.success !== false;
			return { ok, vaultId, foundryId, documentClass: entityType, status: res.status, body, error: ok ? undefined : body?.error ?? bodyError(body, res.status) };
		} catch (err) {
			return { ok: false, vaultId, foundryId, documentClass: entityType, status: 0, error: err instanceof Error ? err.message : String(err) };
		}
	}

	/**
	 * List documents matching a relay `filter` (e.g. `documentType:Actor`) for
	 * the reverse (Pull) direction. Returns lightweight references; call `get`
	 * for a hit's full data.
	 */
	async search(filter: string): Promise<SearchResult> {
		const url = `${this.#url('search')}&filter=${encodeURIComponent(filter)}`;
		try {
			const res = await this.#fetch(url, { method: 'GET', headers: { 'x-api-key': this.#config.apiKey } });
			const body = (await res.json().catch(() => undefined)) as { results?: unknown } | undefined;
			if (!res.ok) return { ok: false, hits: [], status: res.status, error: bodyError(body, res.status) };
			const hits = Array.isArray(body?.results) ? body!.results!.map(toHit) : [];
			return { ok: true, hits, status: res.status };
		} catch (err) {
			return { ok: false, hits: [], status: 0, error: err instanceof Error ? err.message : String(err) };
		}
	}

	/** Fetch a single document's full source data by its Foundry uuid. */
	async get(uuid: string): Promise<GetResult> {
		const url = `${this.#url('get')}&uuid=${encodeURIComponent(uuid)}`;
		try {
			const res = await this.#fetch(url, { method: 'GET', headers: { 'x-api-key': this.#config.apiKey } });
			const body = (await res.json().catch(() => undefined)) as { data?: Record<string, unknown> } | undefined;
			if (!res.ok) return { ok: false, status: res.status, error: bodyError(body, res.status) };
			return { ok: true, data: body?.data, status: res.status };
		} catch (err) {
			return { ok: false, status: 0, error: err instanceof Error ? err.message : String(err) };
		}
	}

	/** Base URL for a relay endpoint, already carrying the clientId query param. */
	#url(endpoint: string): string {
		const base = this.#config.baseUrl.replace(/\/+$/, '');
		return `${base}/${endpoint}?clientId=${encodeURIComponent(this.#config.clientId)}`;
	}
}

function toHit(r: unknown): SearchHit {
	const o = (r ?? {}) as Record<string, unknown>;
	return {
		name: String(o['name'] ?? ''),
		uuid: String(o['uuid'] ?? ''),
		subType: String(o['subType'] ?? ''),
		documentType: String(o['documentType'] ?? ''),
		folder: (o['folder'] as string | null) ?? null,
		icon: typeof o['icon'] === 'string' ? o['icon'] : undefined,
	};
}

function bodyError(body: unknown, status: number): string {
	if (body && typeof body === 'object' && 'error' in body) return String((body as { error: unknown }).error);
	return `relay responded ${status}`;
}

/**
 * Foundry-side script: getOrCreate the Folder chain (parent-first, keepId), then
 * assign each pushed doc to its folder via update (create ignores `folder`).
 */
function folderScript(folders: FolderSpec[], assignments: FolderAssignment[]): string {
	return [
		`const folders = ${JSON.stringify(folders)};`,
		`const assignments = ${JSON.stringify(assignments)};`,
		`for (const f of folders) { if (!game.folders.get(f.id)) await Folder.create({ _id: f.id, name: f.name, type: f.type, folder: f.parentId || null }, { keepId: true }); }`,
		`const colls = { Actor: game.actors, Item: game.items, JournalEntry: game.journal };`,
		`let assigned = 0;`,
		`for (const a of assignments) { const doc = colls[a.documentClass]?.get(a.id); if (doc && (doc.folder?.id || null) !== a.folderId) { await doc.update({ folder: a.folderId }); assigned++; } }`,
		`return { folders: folders.length, assigned };`,
	].join('\n');
}

/**
 * A self-contained script (run Foundry-side via /execute-js) that idempotently
 * upserts one document into a compendium pack: delete any prior copy with our
 * deterministic id (also clears stale embedded docs), then create with keepId.
 * Values are JSON-embedded — the data is ours, not user-supplied JS.
 */
function packUpsertScript(entityType: string, pack: string, id: string, data: unknown): string {
	return [
		`const entityType = ${JSON.stringify(entityType)};`,
		`const packId = ${JSON.stringify(pack)};`,
		`const id = ${JSON.stringify(id)};`,
		`const data = ${JSON.stringify(data)};`,
		`const cls = getDocumentClass(entityType);`,
		`const pack = game.packs.get(packId);`,
		`if (!pack) return { error: "Compendium not found: " + packId };`,
		`if (pack.locked) return { error: "Compendium is locked: " + packId };`,
		`if (pack.index.get(id) || (await pack.getDocument(id))) { await cls.deleteDocuments([id], { pack: packId }); }`,
		`const created = await cls.create(data, { pack: packId, keepId: true });`,
		`return { uuid: created?.uuid };`,
	].join('\n');
}
