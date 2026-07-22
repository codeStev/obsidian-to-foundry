// Fabula Ultima niche/optional-rule item types: rule, behavior, effect, and the
// technosphere spheres (hoplosphere, mnemosphere, mnemosphereReceptacle).
// These are rarely authored by hand; the spheres in particular hold registered
// sub-types and pseudo-document collections best finished on the sheet, so they
// map their plain scalar fields and leave the rest to Foundry.
import type { FoundryItem } from '../../types.ts';
import { DEFENSES } from './config.ts';
import type { Src } from './item-fields.ts';
import {
	applyCommon,
	applyPlainCommon,
	attributePairV2,
	boolValue,
	costField,
	damageV2Field,
	effectsField,
	intValue,
	plainEnum,
	plainInt,
	plainStr,
	progressField,
	resourceField,
	standaloneItem,
	targetingField,
	traitsField,
	useWeaponV2Field,
	withImg,
} from './item-fields.ts';

// --- behavior: an NPC "behavior" note (isBehavior defaults true) ---
function buildBehavior(name: string, src: Src, body: string | undefined, errors: string[]): FoundryItem {
	const system: Src = {};
	boolValue(src, 'behavior', 'isBehavior', system);
	intValue(src, 'weight', system, errors, `behavior "${name}"`);
	applyCommon(src, body, system);
	return withImg({ name, type: 'behavior', system }, src);
}

// --- effect: a simple item with a flat point cost ({ value }) ---
function buildEffect(name: string, src: Src, body: string | undefined, errors: string[]): FoundryItem {
	const system: Src = {};
	intValue(src, 'cost', system, errors, `effect "${name}"`); // effect.cost = { value: int }
	applyCommon(src, body, system);
	return withImg({ name, type: 'effect', system }, src);
}

// --- rule: a skill-like optional-rule item (the full standard-fields set) ---
function buildRule(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `rule "${name}"`;
	attributePairV2(src, system, errors, warnings, where);
	useWeaponV2Field(src, system);
	plainStr(src, 'accuracy', 'accuracy', system);
	plainEnum(src, 'defense', DEFENSES, 'defense', system, errors, where);
	damageV2Field(src, system, errors, where);
	targetingField(src, system, errors, where);
	effectsField(src, system, errors, where);
	costField(src, system, errors, where);
	resourceField(src, system, errors, where);
	progressField(src, 'rp', 'rp', system, errors, where);
	progressField(src, 'progress', 'progress', system, errors, where);
	boolValue(src, 'behavior', 'isBehavior', system);
	boolValue(src, 'hasClock', 'hasClock', system);
	intValue(src, 'weight', system, errors, where);
	traitsField(src, system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'rule', system }, src);
}

// --- hoplosphere: a technosphere with a registered effect `type` + coagulation ---
function buildHoplosphere(name: string, src: Src, body: string | undefined, errors: string[]): FoundryItem {
	const system: Src = {};
	plainStr(src, 'type', 'type', system); // must match a registered hoplosphere effect key
	plainInt(src, 'coagulationLevel', 'coagulationLevel', system, errors, `hoplosphere "${name}"`); // 1–4
	applyPlainCommon(src, body, system);
	return withImg({ name, type: 'hoplosphere', system }, src);
}

// --- mnemosphere: a customisable skill-sphere (plain string fields) ---
function buildMnemosphere(name: string, src: Src, body: string | undefined, errors: string[]): FoundryItem {
	const system: Src = {};
	const where = `mnemosphere "${name}"`;
	plainStr(src, 'class', 'class', system);
	plainInt(src, 'level', 'level', system, errors, where);
	plainInt(src, 'maxLevel', 'maxLevel', system, errors, where);
	applyPlainCommon(src, body, system);
	return withImg({ name, type: 'mnemosphere', system }, src);
}

// --- mnemosphereReceptacle: a slotted receptacle (plain fields + slotCount) ---
function buildMnemosphereReceptacle(name: string, src: Src, body: string | undefined, errors: string[]): FoundryItem {
	const system: Src = {};
	plainInt(src, 'slotCount', 'slotCount', system, errors, `mnemosphereReceptacle "${name}"`); // 1–5
	applyPlainCommon(src, body, system);
	return withImg({ name, type: 'mnemosphereReceptacle', system }, src);
}

export const mapBehavior = standaloneItem(buildBehavior);
export const mapEffect = standaloneItem(buildEffect);
export const mapRule = standaloneItem(buildRule);
export const mapHoplosphere = standaloneItem(buildHoplosphere);
export const mapMnemosphere = standaloneItem(buildMnemosphere);
export const mapMnemosphereReceptacle = standaloneItem(buildMnemosphereReceptacle);
