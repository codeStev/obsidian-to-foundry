// Journal mapper + the transport's delete-first idempotency (embedded docs are
// appended by the relay's create+override, so a re-push must clear them first).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildJournalEntry, mapNote } from '../src/core/index.ts';
import type { Frontmatter } from '../src/core/index.ts';
import { RelayClient } from '../src/transport/index.ts';

test('a note with type: journal maps to a one-page JournalEntry', () => {
	const r = mapNote({ systemId: 'projectfu', frontmatter: { type: 'journal', name: 'Rumors' } as Frontmatter, body: 'The barkeep leans in.\n\n- A caravan went missing.', vaultId: 'j/rumors' });
	assert.ok(r.ok);
	const doc = r.doc!;
	assert.equal(doc.name, 'Rumors');
	assert.equal(doc.type, undefined); // JournalEntry has no subtype
	assert.equal((doc.flags as any).obsidianToFoundry.documentClass, 'JournalEntry');
	assert.equal(doc.pages!.length, 1);
	assert.equal(doc.pages![0]!.type, 'text');
	assert.match(doc.pages![0]!.text.content, /<p>The barkeep leans in\.<\/p><ul><li>A caravan went missing\.<\/li><\/ul>/);
});

test('fu-type: journal also triggers the journal mapper', () => {
	const r = mapNote({ systemId: 'projectfu', frontmatter: { 'fu-type': 'journal' } as Frontmatter, body: 'x', vaultId: 'j/x', name: 'Fallback Title' });
	assert.ok(r.ok);
	assert.equal(r.doc!.name, 'Fallback Title'); // falls back to note name
});

test('buildJournalEntry bundles many notes into one multi-page entry', () => {
	const r = buildJournalEntry({
		name: 'The Region',
		vaultId: 'journal/the-region',
		sources: [
			{ name: 'Coast Road', body: 'A cliffside path.' },
			{ name: 'Old Lighthouse', body: 'A crumbling tower.' },
		],
	});
	assert.ok(r.ok);
	assert.deepEqual(r.doc!.pages!.map((p) => p.name), ['Coast Road', 'Old Lighthouse']);
	assert.match(r.doc!.pages![1]!.text.content, /crumbling tower/);
});

test('journal with no pages / no name is rejected', () => {
	assert.equal(buildJournalEntry({ name: 'X', vaultId: 'v', sources: [] }).ok, false);
	assert.equal(buildJournalEntry({ name: '', vaultId: 'v', sources: [{ name: 'p', body: 'b' }] }).ok, false);
});

test('push deletes an embedded-doc document before create (no duplicate pages)', async () => {
	const calls: string[] = [];
	const fetchImpl = async (url: string, init?: RequestInit) => {
		calls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
		return new Response(JSON.stringify({ uuid: 'JournalEntry.x' }), { status: 200 });
	};
	const client = new RelayClient({ baseUrl: 'http://host:3010', apiKey: 'K', clientId: 'w' }, fetchImpl);
	const doc = buildJournalEntry({ name: 'E', vaultId: 'j/e', sources: [{ name: 'p', body: 'b' }] }).doc!;
	await client.push(doc);
	assert.deepEqual(calls, ['DELETE /delete', 'POST /create']); // delete-first, then create
});

test('push does NOT delete-first for a document without embedded docs', async () => {
	const calls: string[] = [];
	const fetchImpl = async (url: string, init?: RequestInit) => {
		calls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
		return new Response(JSON.stringify({}), { status: 200 });
	};
	const client = new RelayClient({ baseUrl: 'http://host:3010', apiKey: 'K', clientId: 'w' }, fetchImpl);
	const doc = mapNote({ systemId: 'projectfu', frontmatter: { 'fu-type': 'npc', name: 'Goblin' } as Frontmatter, vaultId: 'n/g' }).doc!;
	await client.push(doc);
	assert.deepEqual(calls, ['POST /create']); // scalar overwrite is safe; no delete needed
});
