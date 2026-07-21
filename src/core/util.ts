// Pure, dependency-free helpers. Kept separate from index.ts so system mappers
// can import them without a circular dependency through the registry.
import type { FoundryClass, FoundryDocument } from './types.ts';

export const MODULE_FLAG = 'obsidianToFoundry';

/** Parse a wikilink into its target and optional alias. Bare text → target. */
export function parseWikiLink(s: string): { target: string; alias?: string } {
	const m = /^\s*\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]\s*$/.exec(s);
	if (m) return { target: m[1]!.trim(), alias: m[2]?.trim() };
	return { target: s.trim() };
}

/** Type-guarding membership test against a readonly const array. */
export function includes<T extends string>(arr: readonly T[], v: unknown): v is T {
	return typeof v === 'string' && (arr as readonly string[]).includes(v);
}

/** kebab-case slug, used for fallback vault ids. */
export function slugify(s: unknown): string {
	return String(s)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

/**
 * Minimal markdown -> HTML for description fields. Deliberately tiny: the
 * Obsidian plugin will reuse Obsidian's own renderer; real fidelity is a later
 * concern.
 */
export function markdownToHtml(md: unknown): string {
	const text = String(md ?? '').trim();
	if (!text) return '';
	return text
		.split(/\n{2,}/)
		.map((p) => `<p>${p.trim().replace(/\n/g, '<br>')}</p>`)
		.join('');
}

/**
 * Stamp the idempotency flag every document carries. `documentClass` records
 * whether this is an Actor or Item so the transport/macro target the right
 * collection; it's omitted for Actors to keep their output unchanged.
 */
export function withVaultFlag(doc: Omit<FoundryDocument, 'flags'> & { flags?: Record<string, unknown> }, vaultId: string, documentClass: FoundryClass = 'Actor'): FoundryDocument {
	const flags = { ...(doc.flags ?? {}) };
	const info: Record<string, unknown> = { vaultId };
	if (documentClass !== 'Actor') info['documentClass'] = documentClass;
	flags[MODULE_FLAG] = info;
	return { ...doc, flags };
}
