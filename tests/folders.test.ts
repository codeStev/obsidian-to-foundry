// Folder-plan: vault subfolder segments -> Foundry Folder chain + assignments.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFolderPlan, folderId } from '../src/transport/index.ts';

test('builds a parent-first folder chain and assigns docs', () => {
	const { folders, assignments } = buildFolderPlan([
		{ documentClass: 'Actor', foundryId: 'a1', segments: ['Bestiary', 'Goblins'] },
		{ documentClass: 'Actor', foundryId: 'a2', segments: ['Bestiary', 'Dragons'] },
	]);
	// 3 folders: Bestiary, Bestiary/Goblins, Bestiary/Dragons — parent first
	assert.deepEqual(folders.map((f) => f.name), ['Bestiary', 'Goblins', 'Dragons']);
	assert.equal(folders[0]!.parentId, null);
	assert.equal(folders[1]!.parentId, folderId('Actor', ['Bestiary']));
	assert.equal(folders[1]!.id, folderId('Actor', ['Bestiary', 'Goblins']));
	assert.deepEqual(
		assignments.map((a) => a.folderId),
		[folderId('Actor', ['Bestiary', 'Goblins']), folderId('Actor', ['Bestiary', 'Dragons'])],
	);
});

test('folders are per document class (Actor Bestiary != Item Bestiary)', () => {
	const { folders } = buildFolderPlan([
		{ documentClass: 'Actor', foundryId: 'a', segments: ['Bestiary'] },
		{ documentClass: 'Item', foundryId: 'i', segments: ['Bestiary'] },
	]);
	assert.equal(folders.length, 2);
	assert.notEqual(folders[0]!.id, folders[1]!.id);
	assert.equal(folders[0]!.type, 'Actor');
	assert.equal(folders[1]!.type, 'Item');
});

test('root-level docs (no segments) create no folders', () => {
	const { folders, assignments } = buildFolderPlan([{ documentClass: 'Item', foundryId: 'x', segments: [] }]);
	assert.equal(folders.length, 0);
	assert.equal(assignments.length, 0);
});

test('shared prefixes are de-duplicated; folder ids are deterministic', () => {
	const { folders } = buildFolderPlan([
		{ documentClass: 'Item', foundryId: '1', segments: ['A', 'B'] },
		{ documentClass: 'Item', foundryId: '2', segments: ['A', 'B'] },
		{ documentClass: 'Item', foundryId: '3', segments: ['A', 'C'] },
	]);
	// A, A/B, A/C — B appears once despite two docs
	assert.deepEqual(folders.map((f) => f.name), ['A', 'B', 'C']);
	assert.match(folderId('Item', ['A', 'B']), /^[A-Za-z0-9]{16}$/);
});
