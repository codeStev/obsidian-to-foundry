// Multi-world routing: which world does a note's folder belong to? Pure logic,
// extracted from the plugin so it runs under `node --test` without Obsidian.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeFolder, worldForPath } from '../src/routing.ts';

const w = (name: string, folder: string, clientId = 'c-' + name) => ({ name, folder, clientId });

test('routes a note to the world whose folder contains it', () => {
	const worlds = [w('Coastal Run', 'Worlds/Coastal Run'), w('Test World', 'Worlds/Test World')];
	assert.equal(worldForPath(worlds, 'Worlds/Test World/NPCs/Dock Sentinel.md')?.name, 'Test World');
	assert.equal(worldForPath(worlds, 'Worlds/Coastal Run/Items/Sword.md')?.name, 'Coastal Run');
});

test('a note under no world folder returns null (→ "Push to world…")', () => {
	const worlds = [w('Coastal Run', 'Worlds/Coastal Run')];
	assert.equal(worldForPath(worlds, 'Library/Bestiary/Goblin.md'), null);
	assert.equal(worldForPath(worlds, 'Compendiums/Pack/Bat.md'), null);
});

test('worlds without a clientId are ignored (unconnected placeholders)', () => {
	const worlds = [{ name: 'Coastal Run', folder: 'Worlds/Coastal Run', clientId: '' }];
	assert.equal(worldForPath(worlds, 'Worlds/Coastal Run/NPCs/Thug.md'), null);
});

test('longest matching folder wins (nested worlds)', () => {
	const worlds = [w('All Campaigns', 'Worlds'), w('Coastal Run', 'Worlds/Coastal Run')];
	assert.equal(worldForPath(worlds, 'Worlds/Coastal Run/NPCs/Thug.md')?.name, 'Coastal Run');
	assert.equal(worldForPath(worlds, 'Worlds/Other/x.md')?.name, 'All Campaigns');
});

test('matches on folder boundary, not raw prefix', () => {
	// "Worlds/Coast" must NOT capture a note in "Worlds/Coastal Run".
	const worlds = [w('Coast', 'Worlds/Coast')];
	assert.equal(worldForPath(worlds, 'Worlds/Coastal Run/x.md'), null);
	assert.equal(worldForPath(worlds, 'Worlds/Coast/x.md')?.name, 'Coast');
});

test('the world root note itself (path === folder) matches', () => {
	const worlds = [w('Coastal Run', 'Worlds/Coastal Run')];
	assert.equal(worldForPath(worlds, 'Worlds/Coastal Run')?.name, 'Coastal Run');
});

test('tolerates messy folder config (backslashes, extra/trailing slashes)', () => {
	const worlds = [w('Test World', '/Worlds\\\\Test World/')];
	assert.equal(worldForPath(worlds, 'Worlds/Test World/NPCs/x.md')?.name, 'Test World');
});

test('normalizeFolder strips leading/trailing/duplicate slashes and backslashes', () => {
	assert.equal(normalizeFolder('/Worlds//Coastal Run/'), 'Worlds/Coastal Run');
	assert.equal(normalizeFolder('Worlds\\Test World'), 'Worlds/Test World');
});
