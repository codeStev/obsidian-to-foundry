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

test('weapon maps the full schema (impType/hrZero/isBehavior/summary/source/showTitleCard)', () => {
	const s = sys({ 'fu-type': 'weapon', name: 'W', impType: 'heavy', behavior: false, hrZero: true, weight: 2, summary: 'S', source: 'Core p.1', showTitleCard: true }, 'desc');
	assert.equal(s.impType.value, 'heavy');
	assert.equal(s.isBehavior.value, false);
	assert.deepEqual(s.rollInfo, { useWeapon: { hrZero: { value: true } } });
	assert.equal(s.weight.value, 2);
	assert.equal(s.summary.value, 'S');
	assert.equal(s.source, 'Core p.1');
	assert.equal(s.showTitleCard.value, true);
});

test('shield maps category/hands/weight/impType too', () => {
	const s = sys({ 'fu-type': 'shield', name: 'Sh', category: 'brawling', hands: 'two-handed', weight: 1, impType: 'minor' });
	assert.equal(s.category.value, 'brawling');
	assert.equal(s.hands.value, 'two-handed');
	assert.equal(s.impType.value, 'minor');
});

test('armor maps the technosphere slot', () => {
	assert.equal(sys({ 'fu-type': 'armor', name: 'A', slots: 'alpha' }).slots, 'alpha');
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

// --- consumables & loot ---

test('consumable maps ipCost + subtype + summary', () => {
	const r = item({ 'fu-type': 'consumable', name: 'Potion', ipCost: 3, subtype: 'potion', summary: 'Heals.' }, 'Red brew.');
	assert.equal(r.doc!.type, 'consumable');
	const s = r.doc!.system as Record<string, any>;
	assert.equal(s.ipCost.value, 3);
	assert.equal(s.subtype.value, 'potion');
	assert.equal(s.summary.value, 'Heals.');
	assert.match(s.description, /Red brew/);
});

test('treasure maps cost/quantity/origin', () => {
	const s = sys({ 'fu-type': 'treasure', name: 'Gem', cost: 500, quantity: 2, origin: 'Dragon hoard' });
	assert.equal(s.cost.value, 500);
	assert.equal(s.quantity.value, 2);
	assert.equal(s.origin.value, 'Dragon hoard');
});

test('project maps potency/area/flawed with enum validation', () => {
	const s = sys({ 'fu-type': 'project', name: 'Bomb', potency: 'major', area: 'small', flawed: true });
	assert.equal(s.potency.value, 'major');
	assert.equal(s.area.value, 'small');
	assert.equal(s.isFlawed.value, true);
	assert.equal(item({ 'fu-type': 'project', name: 'X', potency: 'godlike' }).ok, false);
});

// --- abilities & spells ---

test('spell uses V1 attributes and an mp cost', () => {
	const s = sys({ 'fu-type': 'spell', name: 'Fireball', attributes: ['ins', 'mig'], accuracy: 0, defense: 'mdef', duration: 'instantaneous', offensive: true, mpCost: 10 });
	assert.deepEqual(s.attributes, { primary: { value: 'ins' }, secondary: { value: 'mig' } });
	assert.deepEqual(s.cost, { resource: 'mp', amount: '10' });
	assert.equal(s.defense, 'mdef');
	assert.equal(s.isOffensive.value, true);
});

test('spell maps the full embedded schema (cost/resource/targeting/effects/impdamage/rollInfo)', () => {
	const s = sys({
		'fu-type': 'spell',
		name: 'Inferno',
		cost: { resource: 'mp', amount: '20', perTarget: true },
		resource: { enabled: true, amount: '10', type: 'hp' },
		targeting: { rule: 'multiple', max: 3 },
		effects: { entries: ['Burning'], prompt: true, duration: { event: 'endOfTurn', interval: 1, tracking: 'source' } },
		impdamage: { value: 15, impType: 'massive', type: 'fire' },
		rollInfo: { hrZero: true, attributes: ['ins', 'mig'], accuracy: 2, damage: { value: 12, type: 'fire' } },
	});
	assert.deepEqual(s.cost, { resource: 'mp', amount: '20', perTarget: true });
	assert.deepEqual(s.resource, { enabled: true, amount: '10', type: 'hp' });
	assert.deepEqual(s.targeting, { rule: 'multiple', max: 3 });
	assert.deepEqual(s.effects.duration, { event: 'endOfTurn', interval: 1, tracking: 'source' });
	assert.deepEqual(s.impdamage, { hasImpDamage: { value: true }, value: 15, impType: { value: 'massive' }, type: { value: 'fire' } });
	assert.deepEqual(s.rollInfo.damage, { hasDamage: { value: true }, value: 12, type: { value: 'fire' } });
	assert.deepEqual(s.rollInfo.attributes, { primary: { value: 'ins' }, secondary: { value: 'mig' } });
});

test('skill maps damage(V2)/useWeapon/targeting/cost/rp', () => {
	const s = sys({
		'fu-type': 'skill',
		name: 'Flurry',
		attributes: ['dex', 'dex'],
		useWeapon: { accuracy: true, damage: true, traits: false },
		damage: 5,
		damageType: 'physical',
		targeting: { rule: 'single', max: 1 },
		cost: { resource: 'ip', amount: '2' },
		rp: { name: 'Combo', current: 0, step: 1, max: 4, enabled: true },
		hasResource: true,
	});
	assert.deepEqual(s.damage, { value: 5, hasDamage: true, type: 'physical' }); // number → hasDamage:true
	assert.deepEqual(s.useWeapon, { accuracy: true, damage: true, traits: false });
	assert.deepEqual(s.targeting, { rule: 'single', max: 1 });
	assert.deepEqual(s.cost, { resource: 'ip', amount: '2' });
	assert.equal(s.rp.max, 4);
	assert.equal(s.hasResource.value, true);
});

test('rejects invalid embedded enum values', () => {
	assert.match(item({ 'fu-type': 'spell', name: 'X', targeting: { rule: 'everyone' } }).errors.join(' '), /targeting.rule/);
	assert.match(item({ 'fu-type': 'spell', name: 'X', cost: { resource: 'gold' } }).errors.join(' '), /cost.resource/);
});

test('skill uses V2 attributes (plain strings) and a plain accuracy', () => {
	const s = sys({ 'fu-type': 'skill', name: 'Reflexes', attributes: ['dex', 'ins'], defense: 'def', accuracy: 'DEX + INS' });
	assert.deepEqual(s.attributes, { primary: 'dex', secondary: 'ins' });
	assert.equal(s.accuracy, 'DEX + INS');
});

test('heroic + miscAbility map their headline fields', () => {
	assert.equal(sys({ 'fu-type': 'heroic', name: 'H', class: 'Rogue', requirement: 'Level 6' }).requirement.value, 'Level 6');
	assert.equal(sys({ 'fu-type': 'miscAbility', name: 'M', weight: 2, hasClock: true }).hasClock.value, true);
});

// --- classes & features ---

test('class maps level + benefits (resources/martials/rituals)', () => {
	const s = sys({ 'fu-type': 'class', name: 'Elementalist', level: 10, mp: true, rituals: ['elementalism'], martials: ['ranged'] });
	assert.deepEqual(s.level, { max: 10 });
	assert.equal(s.benefits.resources.mp.value, true);
	assert.equal(s.benefits.rituals.elementalism.value, true);
	assert.equal(s.benefits.martials.ranged.value, true);
	assert.equal(item({ 'fu-type': 'class', name: 'X', rituals: ['wizardry'] }).ok, false);
});

test('ritual uses V2 attributes and a plain modifier', () => {
	const s = sys({ 'fu-type': 'ritual', name: 'Purify', attributes: ['ins', 'wlp'], modifier: 2, potency: 'minor', area: 'individual' });
	assert.deepEqual(s.attributes, { primary: 'ins', secondary: 'wlp' });
	assert.equal(s.modifier, 2);
	assert.equal(s.potency.value, 'minor');
});

test('classFeature/optionalFeature carry featureType + description', () => {
	const s = sys({ 'fu-type': 'classFeature', name: 'Arcana', featureType: 'projectfu.arcanum' }, 'An arcanum.');
	assert.equal(s.featureType, 'projectfu.arcanum');
	assert.match(s.description, /An arcanum/);
	assert.equal(item({ 'fu-type': 'optionalFeature', name: 'Q' }).doc!.type, 'optionalFeature');
});

test('project/ritual carry a progress clock', () => {
	assert.equal(sys({ 'fu-type': 'project', name: 'P', progress: { max: 8, enabled: true } }).progress.max, 8);
	const r = sys({ 'fu-type': 'ritual', name: 'R', hasRoll: true, progress: { current: 2, max: 6 } });
	assert.equal(r.hasRoll.value, true);
	assert.equal(r.progress.current, 2);
});

// --- niche / optional-rule types ---

test('behavior/effect map their fields', () => {
	assert.equal(sys({ 'fu-type': 'behavior', name: 'B', behavior: true, weight: 2 }).isBehavior.value, true);
	assert.equal(sys({ 'fu-type': 'effect', name: 'E', cost: 3 }).cost.value, 3); // effect.cost is { value }
});

test('rule maps the full skill-like schema', () => {
	const s = sys({ 'fu-type': 'rule', name: 'R', attributes: ['dex', 'ins'], damage: 5, targeting: { rule: 'self' }, hasClock: true, weight: 1 });
	assert.deepEqual(s.attributes, { primary: 'dex', secondary: 'ins' });
	assert.equal(s.damage.value, 5);
	assert.equal(s.targeting.rule, 'self');
	assert.equal(s.hasClock.value, true);
});

test('technosphere spheres map plain scalar fields', () => {
	assert.equal(sys({ 'fu-type': 'hoplosphere', name: 'H', type: 'improveAttribute', coagulationLevel: 3 }).coagulationLevel, 3);
	const m = sys({ 'fu-type': 'mnemosphere', name: 'M', class: 'Rogue', level: 2, maxLevel: 5 }, 'A sphere.');
	assert.equal(m.class, 'Rogue'); // plain string, not { value }
	assert.equal(m.level, 2);
	assert.equal(m.description, 'A sphere.'); // plain description
	assert.equal(sys({ 'fu-type': 'mnemosphereReceptacle', name: 'MR', slotCount: 3 }).slotCount, 3);
});
