// Importer: a Foundry projectfu pack document -> a human-friendly note, and the
// note round-trips back through the forward mapper to the same system data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importFoundryDoc, mapNote } from '../src/core/index.ts';

// A weapon as it appears in src/packs (all defaults present, .value-wrapped).
const weaponDoc = {
	name: 'Broadaxe',
	type: 'weapon',
	_id: 'abc',
	img: 'systems/projectfu/x.png',
	system: {
		summary: { value: '' },
		description: '<p>A heavy axe.</p>',
		cost: { value: 250 },
		isMartial: { value: true },
		quality: { value: '' },
		attributes: { primary: { value: 'mig' }, secondary: { value: 'mig' } },
		accuracy: { value: 0 },
		damage: { value: 10 },
		type: { value: 'melee' },
		category: { value: 'heavy' },
		hands: { value: 'one-handed' },
		impType: { value: 'minor' },
		damageType: { value: 'physical' },
		isBehavior: { value: false },
		weight: { value: 1 },
		source: 'FUCR131',
	},
};

test('imports a weapon into fu-type frontmatter (skipping defaults/noise)', () => {
	const note = importFoundryDoc({ systemId: 'projectfu', doc: weaponDoc })!;
	assert.equal(note.fuType, 'weapon');
	const fm = note.frontmatter as Record<string, any>;
	assert.equal(fm['fu-type'], 'weapon');
	assert.equal(fm.name, 'Broadaxe');
	assert.equal(fm.cost, 250);
	assert.equal(fm.damage, 10);
	assert.equal(fm.category, 'heavy');
	assert.equal(fm.martial, true);
	assert.deepEqual(fm.attributes, ['mig', 'mig']);
	assert.match(note.body, /A heavy axe/);
	// noise skipped:
	assert.equal(fm.quality, undefined);
	assert.equal(fm.accuracy, undefined); // 0 → omitted
	assert.equal(fm.behavior, undefined); // false → omitted
});

test('imported weapon round-trips through the forward mapper', () => {
	const note = importFoundryDoc({ systemId: 'projectfu', doc: weaponDoc })!;
	const r = mapNote({ systemId: 'projectfu', frontmatter: { ...note.frontmatter }, body: note.body, vaultId: 'rt' });
	assert.ok(r.ok, r.errors.join('; '));
	const s = r.doc!.system as Record<string, any>;
	// every field the forward produced matches the original pack data
	assert.deepEqual(s.attributes, { primary: { value: 'mig' }, secondary: { value: 'mig' } });
	assert.equal(s.cost.value, 250);
	assert.equal(s.damage.value, 10);
	assert.equal(s.category.value, 'heavy');
	assert.equal(s.isMartial.value, true);
});

test('imports an npc with affinities and derived defenses', () => {
	const doc = {
		name: 'Goblin',
		type: 'npc',
		system: {
			level: { value: 5 },
			species: { value: 'humanoid' },
			rank: { value: 'soldier' },
			attributes: { dex: { base: 10 }, ins: { base: 8 }, mig: { base: 8 }, wlp: { base: 6 } },
			affinities: { fire: { base: -1 }, earth: { base: 1 }, poison: { base: 2 } },
			derived: { def: { bonus: 1 }, mdef: { bonus: 0 }, init: { bonus: 2 } },
		},
	};
	const note = importFoundryDoc({ systemId: 'projectfu', doc })!;
	const fm = note.frontmatter as Record<string, any>;
	assert.equal(fm['fu-type'], 'npc');
	assert.deepEqual(fm.attributes, { dex: 10, ins: 8, mig: 8, wlp: 6 });
	assert.deepEqual(fm.vulnerabilities, ['fire']);
	assert.deepEqual(fm.resistances, ['earth']);
	assert.deepEqual(fm.immunities, ['poison']);
	assert.deepEqual(fm.defenses, { def: 1, init: 2 }); // mdef 0 skipped
});

test('skips non-authorable documents (ActiveEffect, rolltable, unknown)', () => {
	assert.equal(importFoundryDoc({ systemId: 'projectfu', doc: { name: 'X', type: 'ActiveEffect' } }), null);
	assert.equal(importFoundryDoc({ systemId: 'projectfu', doc: { name: 'X', type: 'base' } }), null);
	assert.equal(importFoundryDoc({ systemId: 'projectfu', doc: { name: 'X', type: 'quality' } }), null);
});
