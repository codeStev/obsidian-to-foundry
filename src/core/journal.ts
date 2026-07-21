// System-agnostic JournalEntry mapper. A JournalEntry is a plain Foundry
// document (no subtype, no system data) holding one or more text pages, so this
// lives in core rather than under a game system.
//
// Two shapes, both idempotent via flags.obsidianToFoundry.vaultId:
//   - one note  -> a JournalEntry with a single text page (mapJournal)
//   - a folder  -> one JournalEntry with a page per note   (buildJournalEntry)
import type { FoundryJournalPage, MapInput, MapResult } from './types.ts';
import { markdownToHtml, withVaultFlag } from './util.ts';

/** A note (name + markdown body) destined to become one journal page. */
export interface JournalSource {
	name: string;
	body: string;
}

/** Single note -> a one-page JournalEntry. */
export function mapJournal({ frontmatter: fm, body, vaultId, name }: MapInput): MapResult {
	const title = firstString(fm['name'], fm['title'], name);
	if (!title) return { ok: false, errors: ['Missing journal name (and no title to fall back on).'], warnings: [] };
	return buildJournalEntry({ name: title, vaultId, sources: [{ name: title, body }] });
}

/** A set of notes -> one multi-page JournalEntry (folder = entry, notes = pages). */
export function buildJournalEntry(args: { name: string; vaultId: string; sources: JournalSource[] }): MapResult {
	const { name, vaultId, sources } = args;
	const warnings: string[] = [];
	if (!name) return { ok: false, errors: ['Missing journal entry name.'], warnings };
	if (!sources.length) return { ok: false, errors: ['Journal entry has no pages.'], warnings };

	const pages = sources.map((s) => textPage(s.name, s.body));
	const empty = pages.filter((p) => !p.text.content).length;
	if (empty) warnings.push(`${empty} page(s) have empty content.`);

	const doc = withVaultFlag({ name, pages }, vaultId, 'JournalEntry');
	return { ok: true, doc, errors: [], warnings };
}

function textPage(name: string, body: string): FoundryJournalPage {
	return {
		name: name || 'Page',
		type: 'text',
		title: { show: true, level: 1 },
		text: { content: markdownToHtml(body), format: 1 },
	};
}

function firstString(...vals: unknown[]): string {
	for (const v of vals) if (v != null && String(v).trim()) return String(v).trim();
	return '';
}
