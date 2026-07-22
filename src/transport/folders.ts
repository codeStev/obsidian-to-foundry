// Mirror a vault subfolder structure into Foundry sidebar Folders. Pure logic:
// given each pushed doc's document class + its folder-path segments, produce the
// Folder documents to create (parent-first, deterministic ids) and the per-doc
// folder assignments. The relay applies them via /execute-js (relay.organizeFolders).
import { stableFoundryId } from './foundry-id.ts';

/** A Foundry Folder to ensure. `type` is the document class it holds. */
export interface FolderSpec {
	id: string;
	name: string;
	type: string;
	parentId: string | null;
}
/** Assign a pushed document to a folder. */
export interface FolderAssignment {
	documentClass: string;
	id: string;
	folderId: string;
}
/** One pushed doc + where it should live (folder path relative to the pushed root). */
export interface FolderTarget {
	documentClass: string;
	/** The doc's Foundry _id (deterministic push id). */
	foundryId: string;
	/** Folder path segments; empty = the world root (no folder). */
	segments: string[];
}

/** Deterministic Folder id for a (documentClass, path) — stable across re-pushes. */
export function folderId(type: string, segments: string[]): string {
	return stableFoundryId(`folder:${type}:${segments.join('/')}`);
}

/**
 * Build the Folder chain specs (parent-first) + per-doc assignments for a batch.
 * Folders are per document class, so an Actor "Bestiary" and an Item "Bestiary"
 * are distinct. Idempotent: same paths → same ids.
 */
export function buildFolderPlan(targets: readonly FolderTarget[]): { folders: FolderSpec[]; assignments: FolderAssignment[] } {
	const folders = new Map<string, FolderSpec>();
	const assignments: FolderAssignment[] = [];
	for (const t of targets) {
		if (!t.segments.length) continue; // lives at the root — no folder
		for (let i = 0; i < t.segments.length; i++) {
			const prefix = t.segments.slice(0, i + 1);
			const id = folderId(t.documentClass, prefix);
			if (!folders.has(id)) {
				folders.set(id, { id, name: prefix[i]!, type: t.documentClass, parentId: i === 0 ? null : folderId(t.documentClass, prefix.slice(0, i)) });
			}
		}
		assignments.push({ documentClass: t.documentClass, id: t.foundryId, folderId: folderId(t.documentClass, t.segments) });
	}
	return { folders: [...folders.values()], assignments };
}
