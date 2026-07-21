// Public core entry: the system registry and the top-level mapNote() dispatch.
// Re-exports types and helpers so consumers import from one place.
import { fabulaUltima } from './systems/fabula-ultima/index.ts';
import type { Frontmatter, MapResult, NoteResolver, SystemMapper } from './types.ts';

export * from './types.ts';
export { MODULE_FLAG, markdownToHtml, parseWikiLink, slugify, withVaultFlag } from './util.ts';

/** Registry of system mappers, keyed by Foundry system id. */
export const systems: Record<string, SystemMapper> = {
	[fabulaUltima.id]: fabulaUltima,
};

export function mapNote(args: { systemId: string; frontmatter: Frontmatter; body?: string; vaultId: string; name?: string; resolve?: NoteResolver }): MapResult {
	const { systemId, frontmatter, body = '', vaultId, name, resolve } = args;
	const system = systems[systemId];
	if (!system) {
		return { ok: false, errors: [`Unknown system "${systemId}". Known: ${Object.keys(systems).join(', ')}`], warnings: [] };
	}
	return system.map({ frontmatter, body, vaultId, name, resolve });
}
