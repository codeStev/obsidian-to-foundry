// Core, system-agnostic types shared by the CLI (now) and the Obsidian plugin
// (later). A SystemMapper turns an already-parsed note into a Foundry document;
// the caller supplies the frontmatter (CLI: gray-matter, plugin: metadataCache).

export type Frontmatter = Record<string, unknown>;

/** A note reachable from the one being mapped (e.g. a linked attack/item). */
export interface ResolvedNote {
	/** The note's display name (basename), used as a default document name. */
	name: string;
	frontmatter: Frontmatter;
	body?: string;
}

/**
 * Resolves a wikilink target (`Rusty Dagger`, `Items/Rusty Dagger`) to a note.
 * Environment-specific — the plugin uses metadataCache, the CLI walks the vault
 * — so it's injected rather than implemented in core. Returns null if unknown.
 */
export type NoteResolver = (target: string) => ResolvedNote | null;

export interface MapInput {
	frontmatter: Frontmatter;
	body: string;
	/** Stable id for idempotent create-or-update. */
	vaultId: string;
	/** The note's display name (basename) — a fallback document name. */
	name?: string;
	/** Resolves `[[links]]` referenced by the note (e.g. attacks). Optional. */
	resolve?: NoteResolver;
}

/** Which Foundry document collection a mapped doc belongs to. */
export type FoundryClass = 'Actor' | 'Item';

export interface MapResult {
	ok: boolean;
	/** Foundry-ready create-or-update payload. Present iff ok. */
	doc?: FoundryDocument;
	/** Blocking problems — nothing is emitted. */
	errors: string[];
	/** Non-blocking notes (e.g. clamped/overridden values). */
	warnings: string[];
	/** True when the note isn't a pushable document (no fu-type) — skip, not fail. */
	skipped?: boolean;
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
