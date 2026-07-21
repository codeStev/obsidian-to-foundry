// Item mapper tests (standalone Items beyond `basic`). Assert human-friendly
// frontmatter lands on the verified projectfu item schema paths.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapNote } from '../src/core/index.ts';
import type { Frontmatter } from '../src/core/index.ts';

const item = (fm: Frontmatter, body = '', vaultId = 'items/x') => mapNote({ systemId: 'projectfu', frontmatter: fm, body, vaultId, name: 'Fallback' });
const sys = (fm: Frontmatter, body = '') => item(fm, body).doc!.system as Record<string, any>;

test('weapon maps onto the weapon schema', () => {
	const r = item({ 'fu-type': 'weapon', name: 'Iron Sword', cost: 150, martial: true, category: 'sword', hands: 'two-handed', type: 'melee', attributes: ['mig', 'mig'], accuracy: 1, damage: 6, damageType: 'physical', quality: 'None', traits: ['metal'] }, 'A blade.');
	assert.ok(r.ok);
	const s = r.doc!.system as Record<string, any>;
	assert.equal(r.doc!.type, 'weapon');
	assert.deepEqual(s.attributes, { primary: { value: 'mig' }, secondary: { value: 'mig' } });
	assert.equal(s.damage.value, 6);
	assert.equal(s.accuracy.value, 1);
	assert.equal(s.category.value, 'sword');
	assert.equal(s.hands.value, 'two-handed');
	assert.equal(s.isMartial.value, true);
	assert.deepEqual(s.traits, ['metal']);
	assert.match(s.description, /A blade\./);
});

test('customWeapon uses its own type', () => {
	assert.equal(item({ 'fu-type': 'customWeapon', name: 'Odd Blade', type: 'melee' }).doc!.type, 'customWeapon');
});

test('armor def/mdef carry value + scaling attribute', () => {
	const s = sys({ 'fu-type': 'armor', name: 'Bracers', cost: 200, def: 2, defAttribute: 'dex', mdef: 1, init: -1 });
	assert.deepEqual(s.def, { value: 2, attribute: 'dex' });
	assert.deepEqual(s.mdef, { value: 1 });
	assert.equal(s.init.value, -1);
});

test('shield maps accuracy/damage/defense', () => {
	const s = sys({ 'fu-type': 'shield', name: 'Round Shield', damage: 5, defense: 'def', attributes: ['mig', 'mig'] });
	assert.equal(s.damage.value, 5);
	assert.equal(s.defense, 'def'); // plain string, not { value }
});

test('accessory maps init/quality', () => {
	const s = sys({ 'fu-type': 'accessory', name: 'Charm', init: 1, quality: 'Reroll a die.' });
	assert.equal(s.init.value, 1);
	assert.equal(s.quality.value, 'Reroll a die.');
});

test('invalid enum choices are rejected with a clear error', () => {
	const r = item({ 'fu-type': 'weapon', name: 'X', category: 'laser' });
	assert.equal(r.ok, false);
	assert.match(r.errors.join(' '), /category "laser" invalid/);
});

test('a weapon item is flagged as an Item document', () => {
	const flags = item({ 'fu-type': 'weapon', name: 'X' }).doc!.flags as any;
	assert.equal(flags.obsidianToFoundry.documentClass, 'Item');
});
