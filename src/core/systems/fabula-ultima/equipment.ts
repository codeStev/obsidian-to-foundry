// Fabula Ultima equipment item mappers: weapon, customWeapon, armor, shield,
// accessory. Verified against the projectfu item DataModels (weapon/armor/
// shield/accessory-data-model.mjs). Only non-default fields are emitted;
// Foundry's DataModel fills the rest.
import type { FoundryItem } from '../../types.ts';
import { includes } from '../../util.ts';
import { DAMAGE_TYPES, DEFENSES, HANDEDNESS, IMPROVISED_TYPES, WEAPON_CATEGORIES, WEAPON_TYPES } from './config.ts';
import type { Src } from './item-fields.ts';
import { applyCommon, attributePair, boolValue, enumValue, intValue, plainStr, standaloneItem, strValue, traitsField, withImg } from './item-fields.ts';

// --- weapon (and customWeapon, same schema) --------------------------------

function buildWeapon(type: 'weapon' | 'customWeapon'): (name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]) => FoundryItem {
	return (name, src, body, errors, warnings) => {
		const system: Src = {};
		const where = `weapon "${name}"`;
		attributePair(src, system, errors, warnings, where);
		intValue(src, 'accuracy', system, errors, where);
		intValue(src, 'damage', system, errors, where);
		intValue(src, 'cost', system, errors, where);
		intValue(src, 'def', system, errors, where);
		intValue(src, 'mdef', system, errors, where);
		intValue(src, 'init', system, errors, where);
		intValue(src, 'weight', system, errors, where);
		enumValue(src, 'type', WEAPON_TYPES, system, errors, where);
		enumValue(src, 'category', WEAPON_CATEGORIES, system, errors, where);
		enumValue(src, 'hands', HANDEDNESS, system, errors, where);
		enumValue(src, 'damageType', DAMAGE_TYPES, system, errors, where);
		enumValue(src, 'impType', IMPROVISED_TYPES, system, errors, where);
		defenseField(src, system, errors, where);
		boolValue(src, 'martial', 'isMartial', system);
		boolValue(src, 'behavior', 'isBehavior', system);
		hrZeroField(src, system);
		strValue(src, 'quality', system);
		if (src['hasDamage'] === false) system['hasDamage'] = false;
		traitsField(src, system);
		applyCommon(src, body, system);
		return withImg({ name, type, system }, src);
	};
}

// --- armor -----------------------------------------------------------------

function buildArmor(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `armor "${name}"`;
	intValue(src, 'cost', system, errors, where);
	intValue(src, 'init', system, errors, where);
	// def/mdef carry both a flat value and an optional scaling attribute.
	defenseWithAttribute(src, 'def', system, errors, where);
	defenseWithAttribute(src, 'mdef', system, errors, where);
	boolValue(src, 'martial', 'isMartial', system);
	plainStr(src, 'slots', 'slots', system); // technosphere armor slot (alpha/beta/…)
	strValue(src, 'quality', system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'armor', system }, src);
}

// --- shield ----------------------------------------------------------------

function buildShield(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `shield "${name}"`;
	attributePair(src, system, errors, warnings, where);
	intValue(src, 'accuracy', system, errors, where);
	intValue(src, 'damage', system, errors, where);
	intValue(src, 'cost', system, errors, where);
	intValue(src, 'def', system, errors, where);
	intValue(src, 'mdef', system, errors, where);
	intValue(src, 'init', system, errors, where);
	intValue(src, 'weight', system, errors, where);
	enumValue(src, 'type', WEAPON_TYPES, system, errors, where);
	enumValue(src, 'category', WEAPON_CATEGORIES, system, errors, where);
	enumValue(src, 'hands', HANDEDNESS, system, errors, where);
	enumValue(src, 'damageType', DAMAGE_TYPES, system, errors, where);
	enumValue(src, 'impType', IMPROVISED_TYPES, system, errors, where);
	defenseField(src, system, errors, where);
	boolValue(src, 'martial', 'isMartial', system);
	boolValue(src, 'behavior', 'isBehavior', system);
	hrZeroField(src, system);
	strValue(src, 'quality', system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'shield', system }, src);
}

// --- accessory -------------------------------------------------------------

function buildAccessory(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `accessory "${name}"`;
	intValue(src, 'cost', system, errors, where);
	intValue(src, 'def', system, errors, where);
	intValue(src, 'mdef', system, errors, where);
	intValue(src, 'init', system, errors, where);
	strValue(src, 'quality', system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'accessory', system }, src);
}

/** weapon/shield high-roll-zero flag → system.rollInfo.useWeapon.hrZero.value. */
function hrZeroField(src: Src, system: Src): void {
	if (typeof src['hrZero'] === 'boolean') system['rollInfo'] = { useWeapon: { hrZero: { value: src['hrZero'] } } };
}

// --- shared field helpers specific to equipment ----------------------------

/** weapon/shield `defense` is a plain StringField (not `{ value }`). */
function defenseField(src: Src, system: Src, errors: string[], where: string): void {
	if (src['defense'] == null) return;
	if (!includes(DEFENSES, src['defense'])) errors.push(`${where}.defense "${String(src['defense'])}" invalid (${DEFENSES.join('/')}).`);
	else system['defense'] = src['defense'];
}

/** armor def/mdef: `{ value, attribute }`. `def: 3` sets value; `defAttribute: dex` the scaling attr. */
function defenseWithAttribute(src: Src, key: 'def' | 'mdef', system: Src, errors: string[], where: string): void {
	const attrKey = `${key}Attribute`;
	const hasValue = src[key] != null;
	const hasAttr = src[attrKey] != null;
	if (!hasValue && !hasAttr) return;
	const out: Src = {};
	if (hasValue) {
		const n = Number(src[key]);
		if (!Number.isInteger(n)) errors.push(`${where}.${key} = "${String(src[key])}" is not an integer.`);
		else out['value'] = n;
	}
	if (hasAttr) {
		if (!includes(['dex', 'ins', 'mig', 'wlp', ''], src[attrKey])) errors.push(`${where}.${attrKey} "${String(src[attrKey])}" invalid (dex/ins/mig/wlp or "").`);
		else out['attribute'] = src[attrKey];
	}
	if (Object.keys(out).length) system[key] = out;
}

export const mapWeapon = standaloneItem(buildWeapon('weapon'));
export const mapCustomWeapon = standaloneItem(buildWeapon('customWeapon'));
export const mapArmor = standaloneItem(buildArmor);
export const mapShield = standaloneItem(buildShield);
export const mapAccessory = standaloneItem(buildAccessory);
