/*
 * Obsidian → Foundry — paste-once import macro (validation path).
 *
 * Until the relay transport exists (see ROADMAP.md), this is how you get
 * `otf build` output into a world. Create a Script macro, paste this in, drop
 * your generated document JSON into `docs`, and execute.
 *
 * Idempotent: actors are matched on flags.obsidianToFoundry.vaultId, so
 * re-running updates the same actor instead of creating duplicates — exactly
 * the behaviour the relay will implement later.
 */
const MODULE_FLAG = 'obsidianToFoundry';

// Paste one or more `otf build` objects here, comma-separated.
const docs = [
	// { "name": "Goblin Skirmisher", "type": "npc", "system": { ... }, "flags": { ... } },
];

let created = 0;
let updated = 0;
const failures = [];

for (const doc of docs) {
	try {
		const info = doc?.flags?.[MODULE_FLAG] ?? {};
		const vaultId = info.vaultId;
		const cls = info.documentClass ?? 'Actor';

		if (cls === 'Item') {
			const existing = vaultId ? game.items.find((i) => i.getFlag(MODULE_FLAG, 'vaultId') === vaultId) : null;
			if (existing) {
				await existing.update(doc);
				updated++;
			} else {
				await Item.create(doc);
				created++;
			}
			continue;
		}

		if (cls === 'JournalEntry') {
			// Pages don't sync through a parent update(); full-replace them on re-import.
			const existing = vaultId ? game.journal.find((j) => j.getFlag(MODULE_FLAG, 'vaultId') === vaultId) : null;
			if (existing) {
				const { pages, ...entryData } = doc;
				await existing.update(entryData);
				if (Array.isArray(pages)) {
					const ids = existing.pages.map((p) => p.id);
					if (ids.length) await existing.deleteEmbeddedDocuments('JournalEntryPage', ids);
					await existing.createEmbeddedDocuments('JournalEntryPage', pages);
				}
				updated++;
			} else {
				await JournalEntry.create(doc);
				created++;
			}
			continue;
		}

		const existing = vaultId ? game.actors.find((a) => a.getFlag(MODULE_FLAG, 'vaultId') === vaultId) : null;
		if (existing) {
			// Embedded items don't sync through a parent update(), so update the
			// actor's own data, then full-replace items (the note is the source of
			// truth — re-pushing mirrors it exactly, no duplicate attacks).
			const { items, ...actorData } = doc;
			await existing.update(actorData);
			if (Array.isArray(items)) {
				const ids = existing.items.map((i) => i.id);
				if (ids.length) await existing.deleteEmbeddedDocuments('Item', ids);
				await existing.createEmbeddedDocuments('Item', items);
			}
			updated++;
		} else {
			await Actor.create(doc); // items in doc are created with it
			created++;
		}
	} catch (err) {
		console.error('Obsidian import failed for', doc?.name, err);
		failures.push(doc?.name ?? '(unnamed)');
	}
}

const msg = `Obsidian import: ${created} created, ${updated} updated` + (failures.length ? `, ${failures.length} failed (${failures.join(', ')})` : '');
ui.notifications[failures.length ? 'warn' : 'info'](msg);
