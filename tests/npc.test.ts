// Golden-ish tests for the FU NPC mapper. Run: `node --test`.
// These are the backbone of correctness (ROADMAP Phase 1): assert that
// human-friendly frontmatter lands on the verified projectfu schema paths.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapNote } from '../src/core/index.ts';
import type { Frontmatter } from '../src/core/index.ts';

const npc = (frontmatter: Frontmatter, body = '', vaultId = 'test/npc') => mapNote({ systemId: 'projectfu', frontmatter: { 'fu-type': 'npc', ...frontmatter }, body, vaultId });

test('maps a basic NPC onto schema paths', () => {
	const r = npc(
		{
			name: 'Goblin',
			level: 5,
			species: 'humanoid',
			rank: 'soldier',
			attributes: { dex: 10, ins: 8, mig: 8, wlp: 6 },
			resistances: ['earth'],
			vulnerabilities: ['fire'],
			traits: 'Cowardly',
			defenses: { def: 1, init: 2 },
		},
		'A scrawny raider.',
	);
	assert.ok(r.ok, r.errors.join('; '));
	const doc = r.doc!;
	const system = doc.system as any;
	assert.equal(doc.type, 'npc');
	assert.equal(doc.name, 'Goblin');
	assert.equal(system.level.value, 5);
	assert.equal(system.species.value, 'humanoid');
	assert.equal(system.rank.value, 'soldier');
	assert.equal(system.attributes.dex.base, 10);
	assert.equal(system.affinities.earth.base, 1); // resistant
	assert.equal(system.affinities.fire.base, -1); // vulnerable
	assert.equal(system.derived.def.bonus, 1);
	assert.equal(system.derived.init.bonus, 2);
	assert.equal(system.traits.value, 'Cowardly');
	assert.match(system.description, /<p>A scrawny raider\.<\/p>/);
	assert.equal((doc.flags as any).obsidianToFoundry.vaultId, 'test/npc');
});

test('affinity tiers map to base values', () => {
	const r = npc({ name: 'X', absorbs: ['fire'], immunities: ['poison'], resistances: ['air'], vulnerabilities: ['ice'] });
	const aff = (r.doc!.system as any).affinities;
	assert.equal(aff.fire.base, 3); // absorb
	assert.equal(aff.poison.base, 2); // immune
	assert.equal(aff.air.base, 1); // resist
	assert.equal(aff.ice.base, -1); // vulnerable
});

test('explicit hp/mp pins totals and forces rank custom', () => {
	const r = npc({ name: 'Boss', hp: 320, mp: 80, rank: 'elite' });
	assert.ok(r.ok, r.errors.join('; '));
	const system = r.doc!.system as any;
	assert.equal(system.rank.value, 'custom');
	assert.equal(system.resources.hp.bonus, 320);
	assert.equal(system.resources.mp.bonus, 80);
	assert.ok(r.warnings.some((w) => /rank forced to "custom"/.test(w)));
});

test('rejects odd / out-of-range attribute dice', () => {
	assert.equal(npc({ name: 'X', attributes: { dex: 7 } }).ok, false);
	assert.equal(npc({ name: 'X', attributes: { mig: 14 } }).ok, false);
});

test('rejects invalid enums and unknown elements', () => {
	assert.equal(npc({ name: 'X', species: 'dragonoid' }).ok, false);
	assert.equal(npc({ name: 'X', rank: 'boss' }).ok, false);
	assert.equal(npc({ name: 'X', resistances: ['holy'] }).ok, false);
});

test('requires a name', () => {
	assert.equal(npc({ level: 5 }).ok, false);
});

test('maps attacks to embedded basic items', () => {
	const r = npc({
		name: 'Goblin',
		attacks: [
			{ name: 'Rusty Dagger', attributes: ['dex', 'dex'], accuracy: 7, damage: 8, type: 'melee', damageType: 'physical' },
			{ name: 'Thrown Rock', attributes: ['dex', 'ins'], accuracy: 6, damage: 6, type: 'ranged', quality: 'Opportunistic' },
		],
	});
	assert.ok(r.ok, r.errors.join('; '));
	const items = r.doc!.items!;
	assert.equal(items.length, 2);
	const dagger = items[0];
	const ds = dagger.system as any;
	assert.equal(dagger.type, 'basic');
	assert.equal(dagger.name, 'Rusty Dagger');
	assert.equal(ds.attributes.primary.value, 'dex');
	assert.equal(ds.attributes.secondary.value, 'dex');
	assert.equal(ds.accuracy.value, 7);
	assert.equal(ds.damage.value, 8);
	assert.equal(ds.type.value, 'melee');
	assert.equal((items[1].system as any).type.value, 'ranged');
	assert.equal((items[1].system as any).quality.value, 'Opportunistic');
});

test('no items key when there are no attacks', () => {
	const r = npc({ name: 'Unarmed' });
	assert.ok(r.ok);
	assert.equal('items' in r.doc!, false);
});

test('rejects invalid attack enums', () => {
	assert.equal(npc({ name: 'X', attacks: [{ name: 'A', type: 'thrown' }] }).ok, false);
	assert.equal(npc({ name: 'X', attacks: [{ name: 'A', damageType: 'holy' }] }).ok, false);
	assert.equal(npc({ name: 'X', attacks: [{ name: 'A', attributes: ['dex', 'luck'] }] }).ok, false);
	assert.equal(npc({ name: 'X', attacks: [{ accuracy: 5 }] }).ok, false); // missing name
});

test('omits defaulted fields (DataModel fills them)', () => {
	const r = npc({ name: 'Minimal' });
	assert.ok(r.ok);
	assert.deepEqual(Object.keys(r.doc!.system), []);
	assert.equal(r.doc!.type, 'npc');
});
