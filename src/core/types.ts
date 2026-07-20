// Core, system-agnostic types shared by the CLI (now) and the Obsidian plugin
// (later). A SystemMapper turns an already-parsed note into a Foundry document;
// the caller supplies the frontmatter (CLI: gray-matter, plugin: metadataCache).

export type Frontmatter = Record<string, unknown>;

export interface MapInput {
	frontmatter: Frontmatter;
	body: string;
	/** Stable id for idempotent create-or-update. */
	vaultId: string;
}

export interface MapResult {
	ok: boolean;
	/** Foundry-ready create-or-update payload. Present iff ok. */
	doc?: FoundryDocument;
	/** Blocking problems — nothing is emitted. */
	errors: string[];
	/** Non-blocking notes (e.g. clamped/overridden values). */
	warnings: string[];
}

export interface FoundryItem {
	name: string;
	type: string;
	img?: string;
	system: Record<string, unknown>;
}

export interface FoundryDocument {
	name: string;
	type: string;
	img?: string;
	system: Record<string, unknown>;
	/** Embedded documents (e.g. an NPC's attacks). */
	items?: FoundryItem[];
	flags: Record<string, unknown>;
}

/** One per Foundry game system (projectfu, dnd5e, ...). */
export interface SystemMapper {
	readonly id: string;
	map(input: MapInput): MapResult;
}
