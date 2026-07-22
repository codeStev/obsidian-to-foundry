// Public core entry: the system registry and the top-level mapNote() dispatch.
// Re-exports types and helpers so consumers import from one place.
import { mapJournal } from './journal.ts';
import { fabulaUltima } from './systems/fabula-ultima/index.ts';
import type { Frontmatter, ImportedNote, MapResult, NoteResolver, PullResult, SystemMapper } from './types.ts';

export * from './types.ts';
export { buildJournalEntry, mapJournal } from './journal.ts';
export type { JournalSource } from './journal.ts';
export {
	htmlToMarkdown,
	MANAGED_CLOSE,
	MANAGED_OPEN,
	MODULE_FLAG,
	markdownToHtml,
	parseWikiLink,
	slugify,
	spliceManagedBlock,
	withVaultFlag,
	wrapManagedBlock,
} from './util.ts';

/** Registry of system mappers, keyed by Foundry system id. */
export const systems: Record<string, SystemMapper> = {
	[fabulaUltima.id]: fabulaUltima,
};

export function mapNote(args: { systemId: string; frontmatter: Frontmatter; body?: string; vaultId: string; name?: string; resolve?: NoteResolver }): MapResult {
	const { systemId, frontmatter, body = '', vaultId, name, resolve } = args;
	// Journals are plain Foundry documents, not system-specific — dispatch them
	// here (via a neutral `type: journal` or the system's own type field) before
	// handing off to a game-system mapper.
	if (frontmatter['type'] === 'journal' || frontmatter['fu-type'] === 'journal') {
		return mapJournal({ frontmatter, body, vaultId, name, resolve });
	}
	const system = systems[systemId];
	if (!system) {
		return { ok: false, errors: [`Unknown system "${systemId}". Known: ${Object.keys(systems).join(', ')}`], warnings: [] };
	}
	return system.map({ frontmatter, body, vaultId, name, resolve });
}

/** Reverse (Pull) direction: render a Foundry source document into note content. */
export function renderNote(args: { systemId: string; doc: Record<string, unknown>; resolveUuid?: (uuid: string) => string | undefined }): PullResult {
	const { systemId, doc, resolveUuid } = args;
	const system = systems[systemId];
	if (!system) {
		return { ok: false, errors: [`Unknown system "${systemId}". Known: ${Object.keys(systems).join(', ')}`], warnings: [] };
	}
	if (!system.render) {
		return { ok: false, errors: [`System "${systemId}" does not support pulling.`], warnings: [] };
	}
	return system.render({ doc, resolveUuid });
}

/** Convert a Foundry pack document into an authoring note (null = skip / unsupported). */
export function importFoundryDoc(args: { systemId: string; doc: Record<string, unknown> }): ImportedNote | null {
	const system = systems[args.systemId];
	return system?.importDoc ? system.importDoc(args.doc) : null;
}
