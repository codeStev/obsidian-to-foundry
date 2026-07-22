// Fabula Ultima consumable, treasure, and project item mappers. Verified
// against consumable/treasure/project-data-model.mjs. Headline authored fields
// are mapped; embedded sub-models (damage, progress) are left to Foundry.
import type { FoundryItem } from '../../types.ts';
import { AREA, POTENCY, USES } from './config.ts';
import type { Src } from './item-fields.ts';
import { applyCommon, boolValue, enumValue, intValue, plainStr, progressField, standaloneItem, strValue, withImg } from './item-fields.ts';

function buildConsumable(name: string, src: Src, body: string | undefined, errors: string[]): FoundryItem {
	const system: Src = {};
	const where = `consumable "${name}"`;
	intValue(src, 'ipCost', system, errors, where);
	strValue(src, 'subtype', system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'consumable', system }, src);
}

function buildTreasure(name: string, src: Src, body: string | undefined, errors: string[]): FoundryItem {
	const system: Src = {};
	const where = `treasure "${name}"`;
	intValue(src, 'cost', system, errors, where);
	intValue(src, 'quantity', system, errors, where);
	strValue(src, 'origin', system);
	strValue(src, 'subtype', system);
	applyCommon(src, body, system);
	return withImg({ name, type: 'treasure', system }, src);
}

function buildProject(name: string, src: Src, body: string | undefined, errors: string[]): FoundryItem {
	const system: Src = {};
	const where = `project "${name}"`;
	enumValue(src, 'potency', POTENCY, system, errors, where);
	enumValue(src, 'area', AREA, system, errors, where);
	if (src['use'] != null) enumValue(src, 'use', USES, system, errors, where);
	boolValue(src, 'flawed', 'isFlawed', system);
	intValue(src, 'numTinker', system, errors, where);
	intValue(src, 'numHelper', system, errors, where);
	intValue(src, 'lvlVision', system, errors, where);
	progressField(src, 'progress', 'progress', system, errors, where);
	applyCommon(src, body, system);
	return withImg({ name, type: 'project', system }, src);
}

export const mapConsumable = standaloneItem(buildConsumable);
export const mapTreasure = standaloneItem(buildTreasure);
export const mapProject = standaloneItem(buildProject);
