// Shared building blocks for the Fabula Ultima item mappers. Most projectfu
// item fields follow a `{ value: <x> }` shape, so these helpers keep the
// per-type mappers short and consistent, and centralise validation.
import type { FoundryItem, MapInput, MapResult } from '../../types.ts';
import { includes, markdownToHtml, withVaultFlag } from '../../util.ts';
import { ATTRIBUTES } from './config.ts';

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
