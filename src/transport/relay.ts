// Client for the ThreeHats foundryvtt-rest-api relay. Self-host it on the
// tailnet next to Foundry (ROADMAP.md Phase 2). Auth is an `x-api-key` header;
// the target world is selected with the `clientId` query param.
//
// We push with the entity /create endpoint using keepId+override and a
// deterministic _id, so each push upserts by vaultId in a single call.
import type { FoundryDocument } from '../core/index.ts';
import { MODULE_FLAG } from '../core/index.ts';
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

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class RelayClient {
	readonly #config: RelayConfig;
	readonly #fetch: FetchLike;

	constructor(config: RelayConfig, fetchImpl: FetchLike = fetch) {
		this.#config = config;
		this.#fetch = fetchImpl;
	}

	/** Idempotent upsert of a document (Actor or Item) keyed on its vaultId flag. */
	async push(doc: FoundryDocument): Promise<PushResult> {
		const info = (doc.flags as Record<string, { vaultId?: string; documentClass?: string }> | undefined)?.[MODULE_FLAG];
		const vaultId = info?.vaultId ?? '';
		const entityType = info?.documentClass ?? 'Actor';
		const foundryId = stableFoundryId(vaultId);

		const base = this.#config.baseUrl.replace(/\/+$/, '');
		const url = `${base}/create?clientId=${encodeURIComponent(this.#config.clientId)}`;
		const payload = {
			entityType,
			keepId: true,
			override: true,
			data: { ...doc, _id: foundryId },
		};

		try {
			const res = await this.#fetch(url, {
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
}

function bodyError(body: unknown, status: number): string {
	if (body && typeof body === 'object' && 'error' in body) return String((body as { error: unknown }).error);
	return `relay responded ${status}`;
}
