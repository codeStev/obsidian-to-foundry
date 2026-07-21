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

test('resolves attack wikilinks via a NoteResolver', () => {
	const notes: Record<string, { name: string; frontmatter: Record<string, unknown>; body?: string }> = {
		'Rusty Dagger': { name: 'Rusty Dagger', frontmatter: { attributes: ['dex', 'dex'], accuracy: 7, damage: 8, type: 'melee' }, body: 'A notched blade.' },
		'Fire Breath': { name: 'Fire Breath', frontmatter: { attributes: ['wlp', 'wlp'], accuracy: 9, damage: 20, type: 'ranged', damageType: 'fire' } },
	};
	const r = mapNote({
		systemId: 'projectfu',
		frontmatter: { 'fu-type': 'npc', name: 'Dragon', attacks: ['[[Rusty Dagger]]', '[[Fire Breath|Searing Breath]]'] },
		body: '',
		vaultId: 'npc/dragon',
		resolve: (t) => notes[t] ?? null,
	});
	assert.ok(r.ok, r.errors.join('; '));
	const items = r.doc!.items!;
	assert.equal(items.length, 2);
	assert.equal(items[0].name, 'Rusty Dagger');
	assert.equal((items[0].system as any).accuracy.value, 7);
	assert.match((items[0].system as any).description, /notched blade/); // body → description
	assert.equal(items[1].name, 'Searing Breath'); // alias wins
	assert.equal((items[1].system as any).damageType.value, 'fire');
});

test('unresolved / resolver-less links error clearly', () => {
	// no resolver at all
	assert.equal(npc({ name: 'X', attacks: ['[[Whatever]]'] }).ok, false);
	// resolver returns null
	const r = mapNote({ systemId: 'projectfu', frontmatter: { 'fu-type': 'npc', name: 'X', attacks: ['[[Ghost]]'] }, body: '', vaultId: 'x', resolve: () => null });
	assert.equal(r.ok, false);
	assert.match(r.errors.join(' '), /could not resolve "\[\[Ghost\]\]"/);
});

test('inline attack objects still work alongside links', () => {
	const r = mapNote({
		systemId: 'projectfu',
		frontmatter: { 'fu-type': 'npc', name: 'Mixed', attacks: ['[[Claw]]', { name: 'Bite', accuracy: 5, damage: 10 }] },
		body: '',
		vaultId: 'npc/mixed',
		resolve: (t) => (t === 'Claw' ? { name: 'Claw', frontmatter: { accuracy: 6, damage: 6 } } : null),
	});
	assert.ok(r.ok, r.errors.join('; '));
	assert.deepEqual(
		r.doc!.items!.map((i) => i.name),
		['Claw', 'Bite'],
	);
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

test('maps a standalone basic item (fu-type: basic → Item)', () => {
	const r = mapNote({
		systemId: 'projectfu',
		frontmatter: { 'fu-type': 'basic', attributes: ['dex', 'mig'], accuracy: 8, damage: 12, type: 'melee', damageType: 'fire' },
		body: 'A blazing sword.',
		vaultId: 'items/flame-sword',
		name: 'Flame Sword',
	});
	assert.ok(r.ok, r.errors.join('; '));
	assert.equal(r.doc!.type, 'basic');
	assert.equal(r.doc!.name, 'Flame Sword'); // from the note name (no frontmatter name)
	const sys = r.doc!.system as any;
	assert.equal(sys.accuracy.value, 8);
	assert.equal(sys.damageType.value, 'fire');
	assert.match(sys.description, /blazing sword/);
	assert.equal((r.doc!.flags as any).obsidianToFoundry.documentClass, 'Item');
});

test('omits defaulted fields (DataModel fills them)', () => {
	const r = npc({ name: 'Minimal' });
	assert.ok(r.ok);
	assert.deepEqual(Object.keys(r.doc!.system ?? {}), []);
	assert.equal(r.doc!.type, 'npc');
});

test('maps the full boss/elite schema (villain/role/phases/study/…)', () => {
	const r = npc({
		name: 'Boss',
		villain: 'major',
		role: 'brute',
		phases: 3,
		multipart: 'Head, Claws',
		rank: 'champion',
		replacedSoldiers: 3,
		study: 2,
		useEquipment: true,
		associatedTherioforms: 'dragon',
		pronouns: 'it/its',
		fp: 5,
	});
	assert.ok(r.ok, r.errors.join('; '));
	const s = r.doc!.system as Record<string, any>;
	assert.equal(s.villain.value, 'major');
	assert.equal(s.role.value, 'brute');
	assert.equal(s.phases.value, 3);
	assert.equal(s.multipart.value, 'Head, Claws');
	assert.equal(s.rank.value, 'champion');
	assert.equal(s.rank.replacedSoldiers, 3);
	assert.equal(s.study.value, 2);
	assert.equal(s.useEquipment.value, true);
	assert.equal(s.associatedTherioforms, 'dragon');
	assert.equal(s.resources.pronouns.name, 'it/its');
	assert.equal(s.resources.fp.value, 5);
});

test('rejects out-of-range/invalid full-schema npc fields', () => {
	assert.match(npc({ name: 'X', villain: 'ultimate' }).errors.join(' '), /villain/);
	assert.match(npc({ name: 'X', role: 'tank' }).errors.join(' '), /role/);
	assert.match(npc({ name: 'X', study: 9 }).errors.join(' '), /study/);
	assert.match(npc({ name: 'X', replacedSoldiers: 99 }).errors.join(' '), /replacedSoldiers/);
});
