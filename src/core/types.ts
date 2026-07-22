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
export type FoundryClass = 'Actor' | 'Item' | 'JournalEntry';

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

/** A JournalEntry text page (format 1 = HTML). */
export interface FoundryJournalPage {
	name: string;
	type: 'text';
	title?: { show: boolean; level: number };
	text: { content: string; format: number };
}

export interface FoundryDocument {
	name: string;
	/** Present for Actor/Item docs; absent for JournalEntry (which has no subtype). */
	type?: string;
	img?: string;
	/** Present for Actor/Item docs; absent for JournalEntry. */
	system?: Record<string, unknown>;
	/** Embedded documents (e.g. an NPC's attacks). */
	items?: FoundryItem[];
	/** JournalEntry pages. */
	pages?: FoundryJournalPage[];
	flags: Record<string, unknown>;
}

/** Input to the reverse (Pull) renderer: a full Foundry source document. */
export interface PullInput {
	/** The stored document as returned by the relay's /get (`.data`). */
	doc: Record<string, unknown>;
	/**
	 * Resolves a referenced actor uuid (e.g. a party member) to its display name,
	 * so the renderer can emit a `[[link]]` instead of a raw `Actor.<id>`.
	 * Built from the /search listing by the caller; optional.
	 */
	resolveUuid?: (uuid: string) => string | undefined;
}

export interface PullResult {
	ok: boolean;
	/** Managed frontmatter keys to merge into the note (user keys are preserved). */
	frontmatter?: Record<string, unknown>;
	/** Rendered markdown — the inner content of the managed `otf:foundry-state` block. */
	body?: string;
	/** Suggested filename stem (the document name). */
	name?: string;
	/** Actor subtype (character|npc|party|stash) — used to bucket pulled notes. */
	subType?: string;
	errors: string[];
	warnings: string[];
}

/** A Foundry document converted back into a human-friendly authoring note. */
export interface ImportedNote {
	fuType: string;
	frontmatter: Record<string, unknown>;
	body: string;
	/** Foundry _id, kept so re-imports are stable. */
	id?: string;
}

/** One per Foundry game system (projectfu, dnd5e, ...). */
export interface SystemMapper {
	readonly id: string;
	map(input: MapInput): MapResult;
	/** Reverse (Pull) direction: render a Foundry source doc into note content. */
	render?(input: PullInput): PullResult;
	/** Convert a Foundry pack document into an authoring note (null = skip). */
	importDoc?(doc: Record<string, unknown>): ImportedNote | null;
}
