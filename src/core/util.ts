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
 * Pragmatic markdown -> HTML for description and journal fields. Covers the
 * common blocks (headings, unordered/ordered lists, paragraphs) and inline
 * marks (bold, italic, code, links). Not a full CommonMark parser — the
 * Obsidian plugin can swap in Obsidian's own renderer for perfect fidelity.
 */
export function markdownToHtml(md: unknown): string {
	const text = String(md ?? '').trim();
	if (!text) return '';
	return text.split(/\n{2,}/).map(renderBlock).join('');
}

function renderBlock(block: string): string {
	const lines = block.split('\n');
	const heading = /^(#{1,6})\s+(.*)$/.exec(lines[0]!);
	if (lines.length === 1 && heading) {
		const level = heading[1]!.length;
		return `<h${level}>${inlineMd(heading[2]!)}</h${level}>`;
	}
	if (lines.every((l) => /^\s*[-*+]\s+/.test(l))) {
		return `<ul>${lines.map((l) => `<li>${inlineMd(l.replace(/^\s*[-*+]\s+/, ''))}</li>`).join('')}</ul>`;
	}
	if (lines.every((l) => /^\s*\d+\.\s+/.test(l))) {
		return `<ol>${lines.map((l) => `<li>${inlineMd(l.replace(/^\s*\d+\.\s+/, ''))}</li>`).join('')}</ol>`;
	}
	return `<p>${lines.map(inlineMd).join('<br>')}</p>`;
}

function inlineMd(s: string): string {
	return s
		.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
		.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
		.replace(/`([^`]+)`/g, '<code>$1</code>')
		.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}

/**
 * Minimal HTML -> markdown for pulling a document's `description` (an HTMLField)
 * back into a note. The inverse of markdownToHtml; deliberately tiny — the
 * plugin can swap in a richer converter later.
 */
export function htmlToMarkdown(html: unknown): string {
	const s = String(html ?? '');
	if (!s.trim()) return '';
	return s
		.replace(/<\s*br\s*\/?\s*>/gi, '\n')
		.replace(/<\s*hr\s*\/?\s*>/gi, '\n\n---\n\n')
		.replace(/<\s*li[^>]*>/gi, '- ')
		.replace(/<\/\s*(p|h[1-6]|li|ul|ol|div|tr|blockquote)\s*>/gi, '\n\n')
		.replace(/<\s*(strong|b)\s*>/gi, '**')
		.replace(/<\/\s*(strong|b)\s*>/gi, '**')
		.replace(/<\s*(em|i)\s*>/gi, '*')
		.replace(/<\/\s*(em|i)\s*>/gi, '*')
		.replace(/<[^>]+>/g, '')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;/g, "'")
		.replace(/[ \t]+\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

// A pulled note owns exactly one fenced region; everything outside it (user
// prose, user frontmatter) is preserved across re-pulls.
export const MANAGED_OPEN = '<!-- otf:foundry-state -->';
export const MANAGED_CLOSE = '<!-- /otf -->';

/** Wrap rendered markdown in the managed-region markers (with a warning note). */
export function wrapManagedBlock(inner: string): string {
	return `${MANAGED_OPEN}\n_Synced from Foundry — regenerated on each pull; edits inside are overwritten._\n\n${inner.trim()}\n${MANAGED_CLOSE}`;
}

/**
 * Replace the managed block in a note body, or append one if absent. Text before
 * and after the markers (the user's own prose) is left untouched.
 */
export function spliceManagedBlock(body: string, inner: string): string {
	const block = wrapManagedBlock(inner);
	const start = body.indexOf(MANAGED_OPEN);
	if (start === -1) {
		const trimmed = body.replace(/\s+$/, '');
		return trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`;
	}
	const closeAt = body.indexOf(MANAGED_CLOSE, start);
	const end = closeAt === -1 ? body.length : closeAt + MANAGED_CLOSE.length;
	return body.slice(0, start) + block + body.slice(end);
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
