// Maps a human-friendly `attacks:` list to embedded projectfu "basic" items
// (Fabula Ultima's "Basic Attack" — the idiomatic way NPCs carry attacks).
// Verified against BasicItemDataModel. Only non-default fields are emitted; the
// DataModel fills accuracy 0 / damage 0 / type melee / damageType physical /
// defense def / attributes dex+ins.
import type { FoundryItem, Frontmatter } from '../../types.ts';
import { includes, markdownToHtml } from '../../util.ts';
import { ATTRIBUTES, DAMAGE_TYPES, DEFENSES, WEAPON_TYPES } from './config.ts';

export interface AttackResult {
	items: FoundryItem[];
	errors: string[];
	warnings: string[];
}

export function buildAttacks(fm: Frontmatter): AttackResult {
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
		const name = entry && typeof entry === 'object' ? (entry as Record<string, unknown>)['name'] : undefined;
		const where = `attacks[${i}]${name ? ` "${String(name)}"` : ''}`;
		if (!entry || typeof entry !== 'object') {
			errors.push(`${where}: must be a mapping with at least a name.`);
			return;
		}
		const atk = entry as Record<string, unknown>;
		if (!atk['name']) errors.push(`${where}: missing name.`);

		const system: Record<string, unknown> = {};

		// attributes: [primary, secondary]
		if (atk['attributes'] != null) {
			const pair = asArray(atk['attributes']);
			const [primary, secondary] = pair;
			if (primary != null && !includes(ATTRIBUTES, primary)) errors.push(`${where}: primary attribute "${primary}" invalid (${ATTRIBUTES.join('/')}).`);
			if (secondary != null && !includes(ATTRIBUTES, secondary)) errors.push(`${where}: secondary attribute "${secondary}" invalid (${ATTRIBUTES.join('/')}).`);
			if (pair.length > 2) warnings.push(`${where}: attributes takes [primary, secondary]; extra values ignored.`);
			const attrs: Record<string, unknown> = {};
			if (includes(ATTRIBUTES, primary)) attrs['primary'] = { value: primary };
			if (includes(ATTRIBUTES, secondary)) attrs['secondary'] = { value: secondary };
			if (Object.keys(attrs).length) system['attributes'] = attrs;
		}

		if (atk['accuracy'] != null) {
			const v = intOf(atk['accuracy'], errors, `${where}.accuracy`);
			if (v != null) system['accuracy'] = { value: v };
		}
		if (atk['damage'] != null) {
			const v = intOf(atk['damage'], errors, `${where}.damage`);
			if (v != null) system['damage'] = { value: v };
		}
		if (atk['type'] != null) {
			if (!includes(WEAPON_TYPES, atk['type'])) errors.push(`${where}: type "${String(atk['type'])}" invalid (${WEAPON_TYPES.join('/')}).`);
			else system['type'] = { value: atk['type'] };
		}
		if (atk['damageType'] != null) {
			if (!includes(DAMAGE_TYPES, atk['damageType'])) errors.push(`${where}: damageType "${String(atk['damageType'])}" invalid (${DAMAGE_TYPES.join(', ')}).`);
			else system['damageType'] = { value: atk['damageType'] };
		}
		if (atk['defense'] != null) {
			if (!includes(DEFENSES, atk['defense'])) errors.push(`${where}: defense "${String(atk['defense'])}" invalid (${DEFENSES.join('/')}).`);
			else system['defense'] = atk['defense'];
		}
		if (atk['hasDamage'] === false) system['hasDamage'] = false;
		if (atk['quality'] != null) system['quality'] = { value: String(atk['quality']) };
		if (atk['description'] != null) system['description'] = markdownToHtml(atk['description']);

		const item: FoundryItem = {
			name: atk['name'] != null ? String(atk['name']) : `Attack ${i + 1}`,
			type: 'basic',
			system,
		};
		if (typeof atk['img'] === 'string') item.img = atk['img'];
		items.push(item);
	});

	return { items, errors, warnings };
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
