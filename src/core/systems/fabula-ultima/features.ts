// Fabula Ultima class + feature item mappers: class, classFeature,
// optionalFeature, ritual. classFeature/optionalFeature are plugin-extensible
// container types (their real data is a `featureType`-keyed sub-model), so we
// map the description-bearing shell and pass through an explicit featureType.
import type { FoundryItem } from '../../types.ts';
import { AREA, ATTRIBUTES, POTENCY } from './config.ts';
import type { Src } from './item-fields.ts';
import { includes } from '../../util.ts';
import { applyCommon, attributePairV2, boolValue, intOf, plainInt, plainStr, progressField, standaloneItem, withImg } from './item-fields.ts';

const MARTIALS = ['melee', 'ranged', 'armor', 'shields'] as const;
const RITUALS = ['arcanism', 'chimerism', 'elementalism', 'entropism', 'ritualism', 'spiritism'] as const;
const CLASS_RESOURCES = ['hp', 'mp', 'ip'] as const;

function buildClass(name: string, src: Src, body: string | undefined, errors: string[]): FoundryItem {
	const system: Src = {};
	if (src['level'] != null) {
		const v = intOf(src['level'], errors, `class "${name}".level`);
		if (v != null) system['level'] = { max: v };
	}
	const benefits = classBenefits(src, errors, `class "${name}"`);
	if (benefits) system['benefits'] = benefits;
	applyCommon(src, body, system);
	return withImg({ name, type: 'class', system }, src);
}

/** benefits: resource grants (hp/mp/ip), martial proficiencies, ritual schools. */
function classBenefits(src: Src, errors: string[], where: string): Src | undefined {
	const out: Src = {};
	const resources: Src = {};
	for (const r of CLASS_RESOURCES) if (src[r] === true) resources[r] = { value: true };
	if (Object.keys(resources).length) out['resources'] = resources;

	const martials = flagSet(src['martials'], MARTIALS, `${where}.martials`, errors);
	if (martials) out['martials'] = martials;
	const rituals = flagSet(src['rituals'], RITUALS, `${where}.rituals`, errors);
	if (rituals) out['rituals'] = rituals;
	return Object.keys(out).length ? out : undefined;
}

/** A list like [melee, armor] -> { melee: { value: true }, armor: { value: true } }. */
function flagSet<T extends string>(raw: unknown, choices: readonly T[], where: string, errors: string[]): Src | undefined {
	if (raw == null) return undefined;
	const list = Array.isArray(raw) ? raw.map(String) : String(raw).split(',').map((s) => s.trim()).filter(Boolean);
	const out: Src = {};
	for (const item of list) {
		if (!includes(choices, item)) errors.push(`${where}: "${item}" invalid (${choices.join('/')}).`);
		else out[item] = { value: true };
	}
	return Object.keys(out).length ? out : undefined;
}

function buildRitual(name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]): FoundryItem {
	const system: Src = {};
	const where = `ritual "${name}"`;
	attributePairV2(src, system, errors, warnings, where);
	plainInt(src, 'modifier', 'modifier', system, errors, where);
	if (src['potency'] != null && !includes(POTENCY, src['potency'])) errors.push(`${where}.potency invalid (${POTENCY.join('/')}).`);
	else if (src['potency'] != null) system['potency'] = { value: src['potency'] };
	if (src['area'] != null && !includes(AREA, src['area'])) errors.push(`${where}.area invalid (${AREA.join('/')}).`);
	else if (src['area'] != null) system['area'] = { value: src['area'] };
	boolValue(src, 'hasClock', 'hasClock', system);
	boolValue(src, 'hasRoll', 'hasRoll', system);
	progressField(src, 'progress', 'progress', system, errors, where);
	applyCommon(src, body, system);
	return withImg({ name, type: 'ritual', system }, src);
}

/** A feature shell (classFeature / optionalFeature): description + optional featureType/data. */
function buildFeature(type: 'classFeature' | 'optionalFeature'): (name: string, src: Src, body: string | undefined) => FoundryItem {
	return (name, src, body) => {
		const system: Src = {};
		plainStr(src, 'featureType', 'featureType', system);
		if (src['data'] != null && typeof src['data'] === 'object') system['data'] = src['data'];
		applyCommon(src, body, system);
		return withImg({ name, type, system }, src);
	};
}

export const mapClass = standaloneItem(buildClass);
export const mapRitual = standaloneItem(buildRitual);
export const mapClassFeature = standaloneItem(buildFeature('classFeature'));
export const mapOptionalFeature = standaloneItem(buildFeature('optionalFeature'));
