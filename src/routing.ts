// Pure multi-world routing, extracted from the plugin so it can be unit-tested
// without the Obsidian runtime. Given the configured worlds and a note's vault
// path, pick the world whose folder contains that path.

export interface WorldRef {
	name: string;
	folder: string;
	/** Only worlds with a connected client id are eligible targets. */
	clientId: string;
}

/** Normalise a vault path/folder: forward slashes, no duplicate/leading/trailing slashes. */
export function normalizeFolder(p: string): string {
	return p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '');
}

/**
 * The world whose folder contains `path` — longest matching folder wins, so a
 * note under `Worlds/Coastal Run` beats a broader `Worlds` world. Worlds without
 * a clientId are ignored (unconnected placeholders). Returns null when the path
 * is under no world (e.g. a shared `Library/` note), which the caller turns into
 * a "Push to world…" prompt.
 */
export function worldForPath<W extends WorldRef>(worlds: readonly W[], path: string): W | null {
	const p = normalizeFolder(path);
	let best: W | null = null;
	let bestLen = -1;
	for (const w of worlds) {
		if (!w.clientId) continue;
		const folder = normalizeFolder(w.folder);
		if ((p === folder || p.startsWith(folder + '/')) && folder.length > bestLen) {
			best = w;
			bestLen = folder.length;
		}
	}
	return best;
}
