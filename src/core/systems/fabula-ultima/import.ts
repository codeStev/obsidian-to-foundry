// Reverse of the item mappers: a Foundry projectfu document (as shipped in the
// system's `src/packs/*.json`) -> a human-friendly `fu-type` note. Used by the
// CLI `otf import` to populate an Obsidian vault from the system's compendium
// content. The inverse of the forward mappers in this folder; validated by
// round-tripping (forward(import(doc)) should reproduce the doc's system).
import type { ImportedNote } from '../../types.ts';
import { htmlToMarkdown } from '../../util.ts';

type Sys = Record<string, unknown>;

/** Unwrap a `{ value: x }` wrapper (recursively one level). */
function uv(x: unknown): unknown {
	return x && typeof x === 'object' && !Array.isArray(x) && 'value' in (x as object) ? (x as { value: unknown }).value : x;
}
function obj(x: unknown): Sys {
	return x && typeof x === 'object' && !Array.isArray(x) ? (x as Sys) : {};
}
/** Read system.<path> (dot path), unwrapping a trailing `.value`. */
function get(sys: Sys, path: string): unknown {
	let cur: unknown = sys;
	for (const k of path.split('.')) cur = obj(cur)[k];
	return uv(cur);
}

// --- emit helpers (skip noise: empty strings, false, and optional zeros) ---
function putStr(fm: Sys, key: string, v: unknown): void {
	if (typeof v === 'string' && v.trim()) fm[key] = v;
}
function putNum(fm: Sys, key: string, v: unknown, skipZero = false): void {
	if (typeof v === 'number' && Number.isFinite(v) && !(skipZero && v === 0)) fm[key] = v;
}
function putEnum(fm: Sys, key: string, v: unknown, skipIf?: string): void {
	if (typeof v === 'string' && v && v !== skipIf) fm[key] = v;
}
function putTrue(fm: Sys, key: string, v: unknown): void {
	if (v === true) fm[key] = true;
}
/** system.attributes.{primary,secondary}(.value) -> [p, s]. */
function attrs(sys: Sys): string[] | undefined {
	const p = get(sys, 'attributes.primary');
	const s = get(sys, 'attributes.secondary');
	return typeof p === 'string' && typeof s === 'string' ? [p, s] : undefined;
}
/** summary/source/description shared by standard items. */
function common(fm: Sys, sys: Sys): string {
	putStr(fm, 'summary', get(sys, 'summary'));
	putStr(fm, 'source', typeof sys['source'] === 'string' ? sys['source'] : undefined);
	putTrue(fm, 'showTitleCard', get(sys, 'showTitleCard'));
	return htmlToMarkdown(sys['description']);
}

// --- per-type inverse -------------------------------------------------------

function fromWeapon(sys: Sys, type: 'weapon' | 'customWeapon'): ImportedNote {
	const fm: Sys = {};
	const a = attrs(sys);
	if (a) fm['attributes'] = a;
	putNum(fm, 'cost', get(sys, 'cost'));
	putNum(fm, 'accuracy', get(sys, 'accuracy'), true);
	putNum(fm, 'damage', get(sys, 'damage'), true);
	putNum(fm, 'def', get(sys, 'def'), true);
	putNum(fm, 'mdef', get(sys, 'mdef'), true);
	putNum(fm, 'init', get(sys, 'init'), true);
	putNum(fm, 'weight', get(sys, 'weight'), true);
	putEnum(fm, 'type', get(sys, 'type'));
	putEnum(fm, 'category', get(sys, 'category'));
	putEnum(fm, 'hands', get(sys, 'hands'));
	putEnum(fm, 'damageType', get(sys, 'damageType'));
	putEnum(fm, 'impType', get(sys, 'impType'), 'minor');
	putEnum(fm, 'defense', typeof sys['defense'] === 'string' ? sys['defense'] : undefined, 'def');
	putTrue(fm, 'martial', get(sys, 'isMartial'));
	putTrue(fm, 'behavior', get(sys, 'isBehavior'));
	if (get(sys, 'rollInfo.useWeapon.hrZero') === true) fm['hrZero'] = true;
	putStr(fm, 'quality', get(sys, 'quality'));
	traits(fm, sys);
	return { fuType: type, frontmatter: fm, body: common(fm, sys) };
}

function fromArmorLike(sys: Sys, type: 'armor' | 'shield' | 'accessory'): ImportedNote {
	const fm: Sys = {};
	putNum(fm, 'cost', get(sys, 'cost'));
	putNum(fm, 'init', get(sys, 'init'), true);
	putStr(fm, 'quality', get(sys, 'quality'));
	putTrue(fm, 'martial', get(sys, 'isMartial'));
	if (type === 'armor') {
		defAttr(fm, sys, 'def');
		defAttr(fm, sys, 'mdef');
		putEnum(fm, 'slots', typeof sys['slots'] === 'string' ? sys['slots'] : undefined, 'alpha');
	} else {
		putNum(fm, 'def', get(sys, 'def'), true);
		putNum(fm, 'mdef', get(sys, 'mdef'), true);
	}
	if (type === 'shield') {
		const a = attrs(sys);
		if (a) fm['attributes'] = a;
		putNum(fm, 'damage', get(sys, 'damage'), true);
		putNum(fm, 'accuracy', get(sys, 'accuracy'), true);
		putEnum(fm, 'type', get(sys, 'type'));
		putEnum(fm, 'category', get(sys, 'category'));
		putEnum(fm, 'hands', get(sys, 'hands'));
		putEnum(fm, 'damageType', get(sys, 'damageType'));
	}
	return { fuType: type, frontmatter: fm, body: common(fm, sys) };
}

function fromConsumable(sys: Sys): ImportedNote {
	const fm: Sys = {};
	putNum(fm, 'ipCost', get(sys, 'ipCost'), true);
	putStr(fm, 'subtype', get(sys, 'subtype'));
	return { fuType: 'consumable', frontmatter: fm, body: common(fm, sys) };
}

function fromSpell(sys: Sys): ImportedNote {
	const fm: Sys = {};
	putStr(fm, 'class', get(sys, 'class'));
	const a = attrs(sys);
	if (a) fm['attributes'] = a;
	putNum(fm, 'accuracy', get(sys, 'accuracy'), true);
	putEnum(fm, 'defense', typeof sys['defense'] === 'string' ? sys['defense'] : undefined);
	putEnum(fm, 'duration', get(sys, 'duration'), 'instantaneous');
	putTrue(fm, 'offensive', get(sys, 'isOffensive'));
	putTrue(fm, 'behavior', get(sys, 'isBehavior'));
	putTrue(fm, 'hasRoll', get(sys, 'hasRoll'));
	putStr(fm, 'opportunity', typeof sys['opportunity'] === 'string' ? sys['opportunity'] : undefined);
	cost(fm, sys);
	traits(fm, sys);
	return { fuType: 'spell', frontmatter: fm, body: common(fm, sys) };
}

function fromSkill(sys: Sys): ImportedNote {
	const fm: Sys = {};
	putStr(fm, 'class', get(sys, 'class'));
	const a = attrs(sys);
	if (a) fm['attributes'] = a;
	putStr(fm, 'accuracy', typeof sys['accuracy'] === 'string' ? sys['accuracy'] : undefined);
	putEnum(fm, 'defense', typeof sys['defense'] === 'string' ? sys['defense'] : undefined);
	if (typeof get(sys, 'damage.value') === 'number' && get(sys, 'damage.hasDamage') === true) {
		fm['damage'] = get(sys, 'damage.value');
		putEnum(fm, 'damageType', get(sys, 'damage.type'));
	}
	traits(fm, sys);
	return { fuType: 'skill', frontmatter: fm, body: common(fm, sys) };
}

function fromHeroic(sys: Sys): ImportedNote {
	const fm: Sys = {};
	putStr(fm, 'subtype', get(sys, 'subtype'));
	putStr(fm, 'class', get(sys, 'class'));
	putStr(fm, 'requirement', get(sys, 'requirement'));
	return { fuType: 'heroic', frontmatter: fm, body: common(fm, sys) };
}

function fromMiscAbility(sys: Sys): ImportedNote {
	const fm: Sys = {};
	putStr(fm, 'opportunity', typeof sys['opportunity'] === 'string' ? sys['opportunity'] : undefined);
	putNum(fm, 'weight', get(sys, 'weight'), true);
	putTrue(fm, 'hasClock', get(sys, 'hasClock'));
	putTrue(fm, 'behavior', get(sys, 'isBehavior'));
	return { fuType: 'miscAbility', frontmatter: fm, body: common(fm, sys) };
}

function fromClass(sys: Sys): ImportedNote {
	const fm: Sys = {};
	const max = get(sys, 'level.max');
	if (typeof max === 'number') fm['level'] = max;
	const b = obj(sys['benefits']);
	for (const r of ['hp', 'mp', 'ip']) if (get(obj(b['resources']), r) === true) fm[r] = true;
	const martials = Object.keys(obj(b['martials'])).filter((k) => get(obj(b['martials']), k) === true);
	if (martials.length) fm['martials'] = martials;
	const rituals = Object.keys(obj(b['rituals'])).filter((k) => get(obj(b['rituals']), k) === true);
	if (rituals.length) fm['rituals'] = rituals;
	return { fuType: 'class', frontmatter: fm, body: common(fm, sys) };
}

function fromRitual(sys: Sys): ImportedNote {
	const fm: Sys = {};
	const a = attrs(sys);
	if (a) fm['attributes'] = a;
	putNum(fm, 'modifier', typeof sys['modifier'] === 'number' ? sys['modifier'] : undefined, true);
	putEnum(fm, 'potency', get(sys, 'potency'), 'minor');
	putEnum(fm, 'area', get(sys, 'area'), 'individual');
	putTrue(fm, 'hasClock', get(sys, 'hasClock'));
	putTrue(fm, 'hasRoll', get(sys, 'hasRoll'));
	return { fuType: 'ritual', frontmatter: fm, body: common(fm, sys) };
}

function fromProject(sys: Sys): ImportedNote {
	const fm: Sys = {};
	putEnum(fm, 'potency', get(sys, 'potency'), 'minor');
	putEnum(fm, 'area', get(sys, 'area'), 'individual');
	putEnum(fm, 'use', get(sys, 'use'), 'consumable');
	putTrue(fm, 'flawed', get(sys, 'isFlawed'));
	putNum(fm, 'numTinker', get(sys, 'numTinker'));
	putNum(fm, 'numHelper', get(sys, 'numHelper'), true);
	putNum(fm, 'lvlVision', get(sys, 'lvlVision'), true);
	return { fuType: 'project', frontmatter: fm, body: common(fm, sys) };
}

function fromRule(sys: Sys): ImportedNote {
	const fm: Sys = {};
	const a = attrs(sys);
	if (a) fm['attributes'] = a;
	putStr(fm, 'accuracy', typeof sys['accuracy'] === 'string' ? sys['accuracy'] : undefined);
	putTrue(fm, 'hasClock', get(sys, 'hasClock'));
	putNum(fm, 'weight', get(sys, 'weight'), true);
	traits(fm, sys);
	return { fuType: 'rule', frontmatter: fm, body: common(fm, sys) };
}

// Sheet-only / niche: emit a reference note (featureType/scalars + description).
function fromFeature(sys: Sys, type: string): ImportedNote {
	const fm: Sys = {};
	putStr(fm, 'featureType', typeof sys['featureType'] === 'string' ? sys['featureType'] : undefined);
	putNum(fm, 'coagulationLevel', typeof sys['coagulationLevel'] === 'number' ? sys['coagulationLevel'] : undefined);
	putStr(fm, 'class', get(sys, 'class'));
	return { fuType: type, frontmatter: fm, body: common(fm, sys) };
}

function fromNpc(sys: Sys): ImportedNote {
	const fm: Sys = {};
	putNum(fm, 'level', get(sys, 'level'));
	putEnum(fm, 'species', get(sys, 'species'), 'beast');
	putEnum(fm, 'rank', get(sys, 'rank'), 'soldier');
	putEnum(fm, 'role', get(sys, 'role'), 'custom');
	putEnum(fm, 'villain', get(sys, 'villain'), '');
	const p = get(sys, 'phases');
	if (typeof p === 'number' && p > 1) fm['phases'] = p;
	putStr(fm, 'multipart', get(sys, 'multipart'));
	putNum(fm, 'study', get(sys, 'study'), true);
	putTrue(fm, 'useEquipment', get(sys, 'useEquipment'));
	putStr(fm, 'traits', get(sys, 'traits'));
	// attributes: emit all four bases
	const at = obj(sys['attributes']);
	const attrOut: Sys = {};
	for (const k of ['dex', 'ins', 'mig', 'wlp']) {
		const base = get(obj(at[k]), 'base') ?? obj(at[k])['base'];
		if (typeof base === 'number') attrOut[k] = base;
	}
	if (Object.keys(attrOut).length) fm['attributes'] = attrOut;
	// affinities -> human lists
	const aff = obj(sys['affinities']);
	const lists: Record<string, string[]> = { vulnerabilities: [], resistances: [], immunities: [], absorbs: [] };
	const label: Record<number, keyof typeof lists> = { [-1]: 'vulnerabilities', 1: 'resistances', 2: 'immunities', 3: 'absorbs' };
	for (const [el, o] of Object.entries(aff)) {
		const base = obj(o)['base'];
		if (typeof base === 'number' && label[base]) lists[label[base]]!.push(el);
	}
	for (const [k, arr] of Object.entries(lists)) if (arr.length) fm[k] = arr;
	// derived bonuses
	const der = obj(sys['derived']);
	const defs: Sys = {};
	for (const k of ['def', 'mdef', 'init']) {
		const bonus = obj(der[k])['bonus'];
		if (typeof bonus === 'number' && bonus !== 0) defs[k] = bonus;
	}
	if (Object.keys(defs).length) fm['defenses'] = defs;
	return { fuType: 'npc', frontmatter: fm, body: htmlToMarkdown(sys['description']) };
}

function fromJournal(doc: Sys): ImportedNote {
	// A JournalEntry: first text page's content becomes the body.
	const pages = Array.isArray(doc['pages']) ? (doc['pages'] as Sys[]) : [];
	const text = pages.map((p) => htmlToMarkdown(obj(p['text'])['content'])).filter(Boolean).join('\n\n---\n\n');
	return { fuType: 'journal', frontmatter: { type: 'journal' }, body: text };
}

// --- shared field inverses --------------------------------------------------

function traits(fm: Sys, sys: Sys): void {
	const t = sys['traits'];
	if (Array.isArray(t) && t.length) fm['traits'] = t.map(String);
}
function cost(fm: Sys, sys: Sys): void {
	const c = obj(sys['cost']);
	const amount = c['amount'];
	if (amount != null && String(amount) !== '') {
		const n = Number(amount);
		if (c['resource'] === 'mp' && Number.isFinite(n)) fm['mpCost'] = n;
		else fm['cost'] = { resource: c['resource'], amount: String(amount), ...(c['perTarget'] === true ? { perTarget: true } : {}) };
	}
}
function defAttr(fm: Sys, sys: Sys, key: 'def' | 'mdef'): void {
	const o = obj(sys[key]);
	if (typeof o['value'] === 'number' && o['value'] !== 0) fm[key] = o['value'];
	if (typeof o['attribute'] === 'string' && o['attribute'] !== '') fm[`${key}Attribute`] = o['attribute'];
}

// --- dispatch ---------------------------------------------------------------

const ITEM: Record<string, (sys: Sys) => ImportedNote> = {
	weapon: (s) => fromWeapon(s, 'weapon'),
	customWeapon: (s) => fromWeapon(s, 'customWeapon'),
	armor: (s) => fromArmorLike(s, 'armor'),
	shield: (s) => fromArmorLike(s, 'shield'),
	accessory: (s) => fromArmorLike(s, 'accessory'),
	consumable: fromConsumable,
	spell: fromSpell,
	skill: fromSkill,
	heroic: fromHeroic,
	miscAbility: fromMiscAbility,
	class: fromClass,
	ritual: fromRitual,
	project: fromProject,
	rule: fromRule,
	classFeature: (s) => fromFeature(s, 'classFeature'),
	optionalFeature: (s) => fromFeature(s, 'optionalFeature'),
	hoplosphere: (s) => fromFeature(s, 'hoplosphere'),
	mnemosphere: (s) => fromFeature(s, 'mnemosphere'),
};

/**
 * Convert a Foundry projectfu document to a note, or null for types we don't
 * import (ActiveEffect, quality, rolltable, folder…).
 */
export function importDoc(doc: Record<string, unknown>): ImportedNote | null {
	const type = String(doc['type'] ?? '');
	let note: ImportedNote | null = null;
	if (type === 'npc') note = fromNpc(obj(doc['system']));
	else if (doc['pages'] != null && type === '') note = fromJournal(doc); // JournalEntry (no type field)
	else if (ITEM[type]) note = ITEM[type]!(obj(doc['system']));
	if (!note) return null;
	const name = typeof doc['name'] === 'string' ? doc['name'] : '';
	note.frontmatter = { 'fu-type': note.fuType, name, ...note.frontmatter };
	if (typeof doc['img'] === 'string' && !doc['img']!.toString().includes('mystery-man') && !doc['img']!.toString().includes('svg/item-bag')) note.frontmatter['img'] = doc['img'];
	note.id = typeof doc['_id'] === 'string' ? doc['_id'] : undefined;
	return note;
}
