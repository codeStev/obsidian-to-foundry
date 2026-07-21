// Maps an NPC's `attacks:` list to embedded projectfu "basic" items (Fabula
// Ultima's "Basic Attack"). Each entry is either:
//   - a wikilink/name ("[[Rusty Dagger]]", "[[X|Alias]]", "Rusty Dagger") that
//     a NoteResolver turns into a reusable attack/item note, or
//   - an inline mapping ({ name, accuracy, ... }) for one-offs.
// Verified against BasicItemDataModel. Only non-default fields are emitted.
import type { FoundryItem, Frontmatter, NoteResolver } from '../../types.ts';
import { includes, markdownToHtml, parseWikiLink } from '../../util.ts';
import { ATTRIBUTES, DAMAGE_TYPES, DEFENSES, WEAPON_TYPES } from './config.ts';

export interface AttackResult {
	items: FoundryItem[];
	errors: string[];
	warnings: string[];
}

export function buildAttacks(fm: Frontmatter, resolve?: NoteResolver): AttackResult {
	const errors: string[] = [];
	const warnings: string[] = [];
	const items: FoundryItem[] = [];

	const raw = fm['attacks'];
	if (raw == null) return { items, errors, warnings };
	if (!Array.isArray(raw)) {
		errors.push('attacks must be a list.');
		return { items, errors, warnings };
	}

	raw.forEach((entry: unknown, i: number) => {
		if (typeof entry === 'string') {
			const link = parseWikiLink(entry);
			const where = `attacks[${i}] "${entry}"`;
			if (!resolve) {
				errors.push(`${where}: can't resolve links here (push from the plugin or CLI, not core).`);
				return;
			}
			const note = resolve(link.target);
			if (!note) {
				errors.push(`${where}: could not resolve "[[${link.target}]]".`);
				return;
			}
			const name = link.alias ?? (note.frontmatter['name'] != null ? String(note.frontmatter['name']) : note.name);
			const item = buildBasicItem(name, note.frontmatter, note.body, where, errors, warnings);
			if (item) items.push(item);
		} else if (entry && typeof entry === 'object') {
			const atk = entry as Record<string, unknown>;
			const name = atk['name'] != null ? String(atk['name']) : '';
			const where = `attacks[${i}]${name ? ` "${name}"` : ''}`;
			if (!name) errors.push(`${where}: missing name.`);
			const item = buildBasicItem(name || `Attack ${i + 1}`, atk, undefined, where, errors, warnings);
			if (item) items.push(item);
		} else {
			errors.push(`attacks[${i}]: must be a "[[link]]" or a mapping with a name.`);
		}
	});

	return { items, errors, warnings };
}

/** Build one `basic` item from a field source (inline object or resolved note). */
export function buildBasicItem(name: string, src: Frontmatter, body: string | undefined, where: string, errors: string[], warnings: string[]): FoundryItem | null {
	const system: Record<string, unknown> = {};

	if (src['attributes'] != null) {
		const pair = asArray(src['attributes']);
		const [primary, secondary] = pair;
		if (primary != null && !includes(ATTRIBUTES, primary)) errors.push(`${where}: primary attribute "${primary}" invalid (${ATTRIBUTES.join('/')}).`);
		if (secondary != null && !includes(ATTRIBUTES, secondary)) errors.push(`${where}: secondary attribute "${secondary}" invalid (${ATTRIBUTES.join('/')}).`);
		if (pair.length > 2) warnings.push(`${where}: attributes takes [primary, secondary]; extra values ignored.`);
		const attrs: Record<string, unknown> = {};
		if (includes(ATTRIBUTES, primary)) attrs['primary'] = { value: primary };
		if (includes(ATTRIBUTES, secondary)) attrs['secondary'] = { value: secondary };
		if (Object.keys(attrs).length) system['attributes'] = attrs;
	}
	if (src['accuracy'] != null) {
		const v = intOf(src['accuracy'], errors, `${where}.accuracy`);
		if (v != null) system['accuracy'] = { value: v };
	}
	if (src['damage'] != null) {
		const v = intOf(src['damage'], errors, `${where}.damage`);
		if (v != null) system['damage'] = { value: v };
	}
	if (src['type'] != null) {
		if (!includes(WEAPON_TYPES, src['type'])) errors.push(`${where}: type "${String(src['type'])}" invalid (${WEAPON_TYPES.join('/')}).`);
		else system['type'] = { value: src['type'] };
	}
	if (src['damageType'] != null) {
		if (!includes(DAMAGE_TYPES, src['damageType'])) errors.push(`${where}: damageType "${String(src['damageType'])}" invalid (${DAMAGE_TYPES.join(', ')}).`);
		else system['damageType'] = { value: src['damageType'] };
	}
	if (src['defense'] != null) {
		if (!includes(DEFENSES, src['defense'])) errors.push(`${where}: defense "${String(src['defense'])}" invalid (${DEFENSES.join('/')}).`);
		else system['defense'] = src['defense'];
	}
	if (src['hasDamage'] === false) system['hasDamage'] = false;
	if (src['quality'] != null) system['quality'] = { value: String(src['quality']) };

	// description: explicit frontmatter field wins, else the note body.
	const html = markdownToHtml(src['description'] != null ? src['description'] : body);
	if (html) system['description'] = html;

	const item: FoundryItem = { name, type: 'basic', system };
	if (typeof src['img'] === 'string') item.img = src['img'];
	return item;
}

function asArray(v: unknown): string[] {
	if (Array.isArray(v)) return v.map((x) => String(x));
	return String(v)
		.split(/[,+]/)
		.map((s) => s.trim())
		.filter(Boolean);
}

function intOf(v: unknown, errors: string[], label: string): number | null {
	const n = Number(v);
	if (!Number.isInteger(n)) {
		errors.push(`${label} = "${String(v)}" is not an integer.`);
		return null;
	}
	return n;
}
