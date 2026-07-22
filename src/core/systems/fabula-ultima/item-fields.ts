// Shared building blocks for the Fabula Ultima item mappers. Most projectfu
// item fields follow a `{ value: <x> }` shape, so these helpers keep the
// per-type mappers short and consistent, and centralise validation.
import type { FoundryItem, MapInput, MapResult } from '../../types.ts';
import { includes, markdownToHtml, withVaultFlag } from '../../util.ts';
import { ATTRIBUTES, DAMAGE_TYPES, EFFECT_DURATION, EFFECT_TRACKING, IMPROVISED_TYPES, RESOURCES, TARGETING_RULES } from './config.ts';

/** A field source: inline frontmatter object or a resolved note's frontmatter. */
export type Src = Record<string, unknown>;

export function intOf(v: unknown, errors: string[], label: string): number | null {
	const n = Number(v);
	if (!Number.isInteger(n)) {
		errors.push(`${label} = "${String(v)}" is not an integer.`);
		return null;
	}
	return n;
}

/** Split "a, b" / "a + b" / [a, b] into a trimmed string list. */
export function asArray(v: unknown): string[] {
	if (Array.isArray(v)) return v.map((x) => String(x));
	return String(v)
		.split(/[,+]/)
		.map((s) => s.trim())
		.filter(Boolean);
}

/** system[key] = { value: <int> } when the key is present and valid. */
export function intValue(src: Src, key: string, system: Src, errors: string[], where: string): void {
	if (src[key] == null) return;
	const v = intOf(src[key], errors, `${where}.${key}`);
	if (v != null) system[key] = { value: v };
}

/** system[key] = { value: <string> } (free text, e.g. quality). */
export function strValue(src: Src, key: string, system: Src): void {
	if (src[key] != null) system[key] = { value: String(src[key]) };
}

/** system[key] = { value: <choice> } validated against a const enum. */
export function enumValue<T extends string>(src: Src, key: string, choices: readonly T[], system: Src, errors: string[], where: string): void {
	if (src[key] == null) return;
	if (!includes(choices, src[key])) errors.push(`${where}.${key} "${String(src[key])}" invalid (${choices.join('/')}).`);
	else system[key] = { value: src[key] };
}

/** system[key] = <boolean> when explicitly set (accepts real booleans only). */
export function boolValue(src: Src, key: string, schemaKey: string, system: Src): void {
	if (typeof src[key] === 'boolean') system[schemaKey] = { value: src[key] };
}

/** A plain (non-`{ value }`) integer field, e.g. ritual.modifier. */
export function plainInt(src: Src, key: string, schemaKey: string, system: Src, errors: string[], where: string): void {
	if (src[key] == null) return;
	const v = intOf(src[key], errors, `${where}.${key}`);
	if (v != null) system[schemaKey] = v;
}

/** A plain StringField, e.g. skill.accuracy, spell.opportunity, source. */
export function plainStr(src: Src, key: string, schemaKey: string, system: Src): void {
	if (src[key] != null) system[schemaKey] = String(src[key]);
}

/** A plain StringField validated against a const enum, e.g. weapon/skill.defense. */
export function plainEnum<T extends string>(src: Src, key: string, choices: readonly T[], schemaKey: string, system: Src, errors: string[], where: string): void {
	if (src[key] == null) return;
	if (!includes(choices, src[key])) errors.push(`${where}.${key} "${String(src[key])}" invalid (${choices.join('/')}).`);
	else system[schemaKey] = src[key];
}

/** summary: a one-line StringField at system.summary.value. */
export function summaryField(src: Src, system: Src): void {
	if (src['summary'] != null) system['summary'] = { value: String(src['summary']) };
}

/** Common standard-item fields present on every FUStandardItemDataModel. */
export function applyCommon(src: Src, body: string | undefined, system: Src): void {
	applyDescription(src, body, system);
	summaryField(src, system);
	plainStr(src, 'source', 'source', system);
	boolValue(src, 'showTitleCard', 'showTitleCard', system);
}

/**
 * Like applyCommon but for the few types (mnemosphere/receptacle) whose
 * summary/source/description are PLAIN StringFields, not `{ value }`.
 */
export function applyPlainCommon(src: Src, body: string | undefined, system: Src): void {
	const desc = src['description'] != null ? String(src['description']) : (body ?? '').trim();
	if (desc) system['description'] = desc;
	plainStr(src, 'summary', 'summary', system);
	plainStr(src, 'source', 'source', system);
}

/** traits: a free list -> a Set (serialised as an array). */
export function traitsField(src: Src, system: Src): void {
	if (src['traits'] == null) return;
	const list = Array.isArray(src['traits']) ? src['traits'].map(String) : String(src['traits']).split(',').map((s) => s.trim()).filter(Boolean);
	if (list.length) system['traits'] = list;
}

/** V2 attributes: [primary, secondary] -> system.attributes.{primary,secondary} (plain strings). */
export function attributePairV2(src: Src, system: Src, errors: string[], warnings: string[], where: string): void {
	if (src['attributes'] == null) return;
	const pair = asArray(src['attributes']);
	const [primary, secondary] = pair;
	if (primary != null && !includes(ATTRIBUTES, primary)) errors.push(`${where}: primary attribute "${primary}" invalid (${ATTRIBUTES.join('/')}).`);
	if (secondary != null && !includes(ATTRIBUTES, secondary)) errors.push(`${where}: secondary attribute "${secondary}" invalid (${ATTRIBUTES.join('/')}).`);
	if (pair.length > 2) warnings.push(`${where}: attributes takes [primary, secondary]; extra values ignored.`);
	const attrs: Src = {};
	if (includes(ATTRIBUTES, primary)) attrs['primary'] = primary;
	if (includes(ATTRIBUTES, secondary)) attrs['secondary'] = secondary;
	if (Object.keys(attrs).length) system['attributes'] = attrs;
}

/** attributes: [primary, secondary] -> system.attributes.{primary,secondary}.value */
export function attributePair(src: Src, system: Src, errors: string[], warnings: string[], where: string): void {
	if (src['attributes'] == null) return;
	const pair = asArray(src['attributes']);
	const [primary, secondary] = pair;
	if (primary != null && !includes(ATTRIBUTES, primary)) errors.push(`${where}: primary attribute "${primary}" invalid (${ATTRIBUTES.join('/')}).`);
	if (secondary != null && !includes(ATTRIBUTES, secondary)) errors.push(`${where}: secondary attribute "${secondary}" invalid (${ATTRIBUTES.join('/')}).`);
	if (pair.length > 2) warnings.push(`${where}: attributes takes [primary, secondary]; extra values ignored.`);
	const attrs: Src = {};
	if (includes(ATTRIBUTES, primary)) attrs['primary'] = { value: primary };
	if (includes(ATTRIBUTES, secondary)) attrs['secondary'] = { value: secondary };
	if (Object.keys(attrs).length) system['attributes'] = attrs;
}

/** description: explicit frontmatter field wins, else the note body. */
export function applyDescription(src: Src, body: string | undefined, system: Src): void {
	const html = markdownToHtml(src['description'] != null ? src['description'] : body);
	if (html) system['description'] = html;
}

/** A builder maps a field source to a FoundryItem (or null on hard error). */
export type ItemBuilder = (name: string, src: Src, body: string | undefined, errors: string[], warnings: string[]) => FoundryItem | null;

/**
 * Wrap an item builder into a standalone-Item mapper (name from frontmatter or
 * the note title; flags stamped as an Item document). Shared by every item type.
 */
export function standaloneItem(build: ItemBuilder): (input: MapInput) => MapResult {
	return ({ frontmatter, body, vaultId, name }: MapInput): MapResult => {
		const errors: string[] = [];
		const warnings: string[] = [];
		const itemName = frontmatter['name'] != null ? String(frontmatter['name']) : (name ?? '');
		if (!itemName) errors.push('Missing item name (and no note title to fall back on).');
		const item = build(itemName || 'Item', frontmatter, body, errors, warnings);
		if (errors.length || !item) return { ok: false, errors, warnings };
		const doc = withVaultFlag({ name: item.name, type: item.type, system: item.system, ...(item.img ? { img: item.img } : {}) }, vaultId, 'Item');
		return { ok: true, doc, errors, warnings };
	};
}

/** img passthrough for a built item. */
export function withImg(item: FoundryItem, src: Src): FoundryItem {
	if (typeof src['img'] === 'string') item.img = src['img'];
	return item;
}

// --- embedded sub-model builders (full projectfu schema) -------------------
// Low-level "read from one object, write to another" helpers used by the
// sub-model builders below. `where` is used for validation messages.

function obj(v: unknown): Src | undefined {
	return v && typeof v === 'object' && !Array.isArray(v) ? (v as Src) : undefined;
}
function strInto(o: Src, key: string, out: Src, outKey = key): void {
	if (o[key] != null) out[outKey] = String(o[key]);
}
function intInto(o: Src, key: string, out: Src, errors: string[], where: string, outKey = key): void {
	if (o[key] == null) return;
	const v = intOf(o[key], errors, `${where}.${key}`);
	if (v != null) out[outKey] = v;
}
function boolInto(o: Src, key: string, out: Src, outKey = key): void {
	if (typeof o[key] === 'boolean') out[outKey] = o[key];
}
function enumInto<T extends string>(o: Src, key: string, choices: readonly T[], out: Src, errors: string[], where: string, outKey = key): void {
	if (o[key] == null) return;
	if (!includes(choices, o[key])) errors.push(`${where}.${key} "${String(o[key])}" invalid (${choices.join('/')}).`);
	else out[outKey] = o[key];
}

/** ActionCostDataModel: { resource, amount, perTarget }. `cost:` object or `mpCost:` shorthand. */
export function costField(src: Src, system: Src, errors: string[], where: string): void {
	const c = obj(src['cost']);
	if (c) {
		const out: Src = {};
		enumInto(c, 'resource', RESOURCES, out, errors, `${where}.cost`);
		strInto(c, 'amount', out); // amount is a string (may be a formula)
		boolInto(c, 'perTarget', out);
		if (Object.keys(out).length) system['cost'] = out;
	} else if (src['mpCost'] != null) {
		const v = intOf(src['mpCost'], errors, `${where}.mpCost`);
		if (v != null) system['cost'] = { resource: 'mp', amount: String(v) };
	}
}

/** ResourceDataModel: { enabled, amount, type }. */
export function resourceField(src: Src, system: Src, errors: string[], where: string): void {
	const r = obj(src['resource']);
	if (!r) return;
	const out: Src = {};
	boolInto(r, 'enabled', out);
	strInto(r, 'amount', out);
	enumInto(r, 'type', RESOURCES, out, errors, `${where}.resource`);
	if (Object.keys(out).length) system['resource'] = out;
}

/** TargetingDataModel: { rule, max (0–5) }. */
export function targetingField(src: Src, system: Src, errors: string[], where: string): void {
	const t = obj(src['targeting']);
	if (!t) return;
	const out: Src = {};
	enumInto(t, 'rule', TARGETING_RULES, out, errors, `${where}.targeting`);
	if (t['max'] != null) {
		const v = intOf(t['max'], errors, `${where}.targeting.max`);
		if (v != null && (v < 0 || v > 5)) errors.push(`${where}.targeting.max must be 0-5.`);
		else if (v != null) out['max'] = v;
	}
	if (Object.keys(out).length) system['targeting'] = out;
}

/** EffectApplicationDataModel: { entries[], prompt, duration{event,interval,tracking} }. */
export function effectsField(src: Src, system: Src, errors: string[], where: string): void {
	const e = obj(src['effects']);
	if (!e) return;
	const out: Src = {};
	if (Array.isArray(e['entries'])) out['entries'] = e['entries'].map(String);
	boolInto(e, 'prompt', out);
	const d = obj(e['duration']);
	if (d) {
		const dur: Src = {};
		enumInto(d, 'event', EFFECT_DURATION, dur, errors, `${where}.effects.duration`);
		intInto(d, 'interval', dur, errors, `${where}.effects.duration`);
		enumInto(d, 'tracking', EFFECT_TRACKING, dur, errors, `${where}.effects.duration`);
		if (Object.keys(dur).length) out['duration'] = dur;
	}
	if (Object.keys(out).length) system['effects'] = out;
}

/** ImprovisedDamageDataModel (V1): { hasImpDamage.value, value, impType.value, type.value }. */
export function impDamageField(src: Src, system: Src, errors: string[], where: string): void {
	const i = obj(src['impdamage']);
	if (!i) return;
	const out: Src = { hasImpDamage: { value: true } };
	intInto(i, 'value', out, errors, `${where}.impdamage`);
	if (i['impType'] != null) enumValueInto(i, 'impType', IMPROVISED_TYPES, out, errors, `${where}.impdamage`);
	if (i['type'] != null) enumValueInto(i, 'type', DAMAGE_TYPES, out, errors, `${where}.impdamage`);
	system['impdamage'] = out;
}

/** ProgressDataModel: { name, current, step, max, enabled, style } at system[schemaKey]. */
export function progressField(src: Src, key: string, schemaKey: string, system: Src, errors: string[], where: string): void {
	const p = obj(src[key]);
	if (!p) return;
	const out: Src = {};
	strInto(p, 'name', out);
	strInto(p, 'style', out);
	intInto(p, 'current', out, errors, `${where}.${key}`);
	intInto(p, 'step', out, errors, `${where}.${key}`);
	intInto(p, 'max', out, errors, `${where}.${key}`);
	boolInto(p, 'enabled', out);
	if (Object.keys(out).length) system[schemaKey] = out;
}

/** UseWeaponDataModelV2 (skill): { accuracy, damage, traits } plain booleans. */
export function useWeaponV2Field(src: Src, system: Src): void {
	const u = obj(src['useWeapon']);
	if (!u) return;
	const out: Src = {};
	boolInto(u, 'accuracy', out);
	boolInto(u, 'damage', out);
	boolInto(u, 'traits', out);
	if (Object.keys(out).length) system['useWeapon'] = out;
}

/** DamageDataModelV2 (skill): number → {hasDamage,value}, or object; + damageType/hrZero/onRoll/onApply. */
export function damageV2Field(src: Src, system: Src, errors: string[], where: string): void {
	if (src['damage'] == null && src['damageType'] == null && src['hrZero'] == null) return;
	const out: Src = {};
	if (typeof src['damage'] === 'object' && src['damage'] !== null) {
		const d = src['damage'] as Src;
		intInto(d, 'value', out, errors, `${where}.damage`);
		boolInto(d, 'hasDamage', out);
		boolInto(d, 'hrZero', out);
		strInto(d, 'onRoll', out);
		strInto(d, 'onApply', out);
		if (d['type'] != null) enumInto(d, 'type', DAMAGE_TYPES, out, errors, `${where}.damage`);
	} else if (src['damage'] != null) {
		const v = intOf(src['damage'], errors, `${where}.damage`);
		if (v != null) {
			out['value'] = v;
			out['hasDamage'] = true;
		}
	}
	if (typeof src['hrZero'] === 'boolean') out['hrZero'] = src['hrZero'];
	if (src['damageType'] != null) enumInto(src, 'damageType', DAMAGE_TYPES, out, errors, where, 'type');
	if (Object.keys(out).length) system['damage'] = out;
}

/** Helper for `{ <key>: { value } }` inside a nested out object. */
function enumValueInto<T extends string>(o: Src, key: string, choices: readonly T[], out: Src, errors: string[], where: string): void {
	if (!includes(choices, o[key])) errors.push(`${where}.${key} "${String(o[key])}" invalid (${choices.join('/')}).`);
	else out[key] = { value: o[key] };
}
