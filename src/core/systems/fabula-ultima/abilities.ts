// Fabula Ultima ability item mappers: spell, skill, heroic (skill), miscAbility.
// Verified against spell/base-skill/heroic-skill/misc-ability-data-model.mjs.
// Note: spell uses the V1 attribute shape ({ primary: { value } }) while skill
// uses V2 (plain strings) — hence the two attributePair helpers.
import type { FoundryItem } from '../../types.ts';
import { DEFENSES, DURATION } from './config.ts';
import type { Src } from './item-fields.ts';
import { applyCommon, attributePair, attributePairV2, boolValue, enumValue, intOf, intValue, plainEnum, plainStr, standaloneItem, strValue, traitsField, withImg } from './item-fields.ts';

function buildSpell(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `spell "${name}"`;
	strValue(src, 'class', system);
	attributePair(src, system, errors, warnings, where); // V1
	intValue(src, 'accuracy', system, errors, where);
	plainEnum(src, 'defense', DEFENSES, 'defense', system, errors, where);
	enumValue(src, 'duration', DURATION, system, errors, where);
	boolValue(src, 'offensive', 'isOffensive', system);
	plainStr(src, 'opportunity', 'opportunity', system);
	// mp cost -> the ActionCostDataModel ({ resource, amount }).
	if (src['mpCost'] != null) {
		const v = intOf(src['mpCost'], errors, `${where}.mpCost`);
		if (v != null) system['cost'] = { resource: 'mp', amount: v };
	}
	traitsField(src, system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'spell', system }, src);
}

function buildSkill(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `skill "${name}"`;
	attributePairV2(src, system, errors, warnings, where); // V2
	plainStr(src, 'accuracy', 'accuracy', system); // skill.accuracy is a plain StringField
	plainEnum(src, 'defense', DEFENSES, 'defense', system, errors, where);
	strValue(src, 'class', system);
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
	boolValue(src, 'hasClock', 'hasClock', system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'miscAbility', system }, src);
}

export const mapSpell = standaloneItem(buildSpell);
export const mapSkill = standaloneItem(buildSkill);
export const mapHeroic = standaloneItem(buildHeroic);
export const mapMiscAbility = standaloneItem(buildMiscAbility);
