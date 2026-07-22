// Fabula Ultima ability item mappers: spell, skill, heroic (skill), miscAbility.
// Verified against spell/base-skill/heroic-skill/misc-ability-data-model.mjs.
// Note: spell uses the V1 attribute shape ({ primary: { value } }) while skill
// uses V2 (plain strings) — hence the two attributePair helpers.
import type { FoundryItem } from '../../types.ts';
import { ATTRIBUTES, DAMAGE_TYPES, DEFENSES, DURATION } from './config.ts';
import type { Src } from './item-fields.ts';
import {
	applyCommon,
	attributePair,
	attributePairV2,
	boolValue,
	costField,
	damageV2Field,
	effectsField,
	enumValue,
	impDamageField,
	intOf,
	intValue,
	plainEnum,
	plainStr,
	progressField,
	resourceField,
	standaloneItem,
	strValue,
	targetingField,
	traitsField,
	useWeaponV2Field,
	withImg,
} from './item-fields.ts';
import { includes } from '../../util.ts';

function buildSpell(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `spell "${name}"`;
	strValue(src, 'class', system);
	attributePair(src, system, errors, warnings, where); // V1
	intValue(src, 'accuracy', system, errors, where);
	plainEnum(src, 'defense', DEFENSES, 'defense', system, errors, where);
	enumValue(src, 'duration', DURATION, system, errors, where);
	boolValue(src, 'offensive', 'isOffensive', system);
	boolValue(src, 'behavior', 'isBehavior', system);
	boolValue(src, 'hasRoll', 'hasRoll', system);
	intValue(src, 'weight', system, errors, where);
	plainStr(src, 'opportunity', 'opportunity', system);
	costField(src, system, errors, where);
	resourceField(src, system, errors, where);
	targetingField(src, system, errors, where);
	effectsField(src, system, errors, where);
	impDamageField(src, system, errors, where);
	spellRollInfo(src, system, errors, where);
	traitsField(src, system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'spell', system }, src);
}

function buildSkill(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `skill "${name}"`;
	attributePairV2(src, system, errors, warnings, where); // V2
	useWeaponV2Field(src, system);
	plainStr(src, 'accuracy', 'accuracy', system); // skill.accuracy is a plain StringField
	plainEnum(src, 'defense', DEFENSES, 'defense', system, errors, where);
	strValue(src, 'class', system);
	damageV2Field(src, system, errors, where);
	targetingField(src, system, errors, where);
	effectsField(src, system, errors, where);
	costField(src, system, errors, where);
	resourceField(src, system, errors, where);
	progressField(src, 'rp', 'rp', system, errors, where); // resource points clock
	boolValue(src, 'hasResource', 'hasResource', system);
	boolValue(src, 'hasRoll', 'hasRoll', system);
	traitsField(src, system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'skill', system }, src);
}

function buildHeroic(name: string, src: Src, body: string | undefined): FoundryItem {
	const system: Src = {};
	strValue(src, 'subtype', system);
	strValue(src, 'class', system);
	strValue(src, 'requirement', system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'heroic', system }, src);
}

function buildMiscAbility(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `miscAbility "${name}"`;
	plainStr(src, 'opportunity', 'opportunity', system);
	intValue(src, 'weight', system, errors, where);
	boolValue(src, 'behavior', 'isBehavior', system);
	boolValue(src, 'hasClock', 'hasClock', system);
	progressField(src, 'progress', 'progress', system, errors, where);
	applyCommon(src, body, system);
	return withImg({ name, type: 'miscAbility', system }, src);
}

/**
 * Spell rollInfo (V1): { useWeapon.hrZero.value, attributes.{p,s}.value,
 * accuracy.value, damage.{hasDamage.value,value,type.value} } — for spells that
 * also make a weapon-style attack roll. Authored as a friendly `rollInfo` object.
 */
function spellRollInfo(src: Src, system: Src, errors: string[], where: string): void {
	const r = src['rollInfo'];
	if (!r || typeof r !== 'object' || Array.isArray(r)) return;
	const o = r as Src;
	const out: Src = {};
	if (typeof o['hrZero'] === 'boolean') out['useWeapon'] = { hrZero: { value: o['hrZero'] } };
	if (o['attributes'] != null) {
		const pair = Array.isArray(o['attributes']) ? o['attributes'].map(String) : [];
		const attrs: Src = {};
		if (includes(ATTRIBUTES, pair[0])) attrs['primary'] = { value: pair[0] };
		if (includes(ATTRIBUTES, pair[1])) attrs['secondary'] = { value: pair[1] };
		if (Object.keys(attrs).length) out['attributes'] = attrs;
	}
	if (o['accuracy'] != null) {
		const v = intOf(o['accuracy'], errors, `${where}.rollInfo.accuracy`);
		if (v != null) out['accuracy'] = { value: v };
	}
	const dmg = o['damage'];
	if (dmg && typeof dmg === 'object' && !Array.isArray(dmg)) {
		const d = dmg as Src;
		const dout: Src = { hasDamage: { value: true } };
		if (d['value'] != null) {
			const v = intOf(d['value'], errors, `${where}.rollInfo.damage`);
			if (v != null) dout['value'] = v;
		}
		if (d['type'] != null) {
			if (!includes(DAMAGE_TYPES, d['type'])) errors.push(`${where}.rollInfo.damage.type invalid (${DAMAGE_TYPES.join('/')}).`);
			else dout['type'] = { value: d['type'] };
		}
		out['damage'] = dout;
	}
	if (Object.keys(out).length) system['rollInfo'] = out;
}

export const mapSpell = standaloneItem(buildSpell);
export const mapSkill = standaloneItem(buildSkill);
export const mapHeroic = standaloneItem(buildHeroic);
export const mapMiscAbility = standaloneItem(buildMiscAbility);
