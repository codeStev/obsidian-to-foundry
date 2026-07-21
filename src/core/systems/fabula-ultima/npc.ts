// Fabula Ultima (projectfu) NPC mapper: human-friendly frontmatter -> Foundry
// `npc` actor JSON. Because projectfu uses DataModels, Actor.create() fills all
// defaults, so we only emit fields that differ. We never emit _id, _key,
// _stats, ownership or prototypeToken — Foundry generates those.
import type { FoundryDocument, Frontmatter, MapInput, MapResult } from '../../types.ts';
import { includes, markdownToHtml, withVaultFlag } from '../../util.ts';
import { buildAttacks } from './attacks.ts';
import { AFFINITY, ATTR_MAX, ATTR_MIN, ATTRIBUTES, ELEMENTS, LEVEL_MAX, LEVEL_MIN, RANKS, ROLE, SPECIES, VILLAIN } from './config.ts';

export function mapNpc({ frontmatter: fm, body, vaultId, name: noteName, resolve }: MapInput): MapResult {
	const errors: string[] = [];
	const warnings: string[] = [];
	const system: Record<string, unknown> = {};

	const nameRaw = fm['name'] ?? fm['title'] ?? noteName;
	const name = nameRaw != null ? String(nameRaw) : '';
	if (!name) errors.push('Missing "name" (and no title to fall back on).');

	// --- level ---
	if (fm['level'] != null) {
		const lvl = intOf(fm['level'], errors, 'level');
		if (lvl != null) {
			if (lvl < LEVEL_MIN || lvl > LEVEL_MAX) errors.push(`level ${lvl} out of range ${LEVEL_MIN}-${LEVEL_MAX}.`);
			else system['level'] = { value: lvl };
		}
	}

	// --- attributes (even, 6..12) ---
	const attrs = (fm['attributes'] as Record<string, unknown> | undefined) ?? pick(fm, ATTRIBUTES);
	if (attrs && Object.keys(attrs).length) {
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(attrs)) {
			if (!includes(ATTRIBUTES, key)) {
				warnings.push(`Unknown attribute "${key}" ignored (expected ${ATTRIBUTES.join('/')}).`);
				continue;
			}
			const v = intOf(attrs[key], errors, `attributes.${key}`);
			if (v == null) continue;
			if (v < ATTR_MIN || v > ATTR_MAX || v % 2 !== 0) {
				errors.push(`attributes.${key} = ${v} must be an even number in ${ATTR_MIN}-${ATTR_MAX}.`);
				continue;
			}
			out[key] = { base: v };
		}
		if (Object.keys(out).length) system['attributes'] = out;
	}

	// --- species ---
	if (fm['species'] != null) {
		if (!includes(SPECIES, fm['species'])) errors.push(`species "${String(fm['species'])}" invalid. One of: ${SPECIES.join(', ')}.`);
		else system['species'] = { value: fm['species'] };
	}

	// --- rank + HP/MP pinning ---
	let rank: string | undefined = typeof fm['rank'] === 'string' ? fm['rank'] : undefined;
	if (fm['rank'] != null && !includes(RANKS, fm['rank'])) {
		errors.push(`rank "${String(fm['rank'])}" invalid. One of: ${RANKS.join(', ')}.`);
		rank = undefined;
	}
	// Explicit hp/mp pins the max, which the schema only honours for rank "custom".
	const hasPin = fm['hp'] != null || fm['mp'] != null;
	if (hasPin) {
		if (rank && rank !== 'custom') warnings.push(`hp/mp given, so rank forced to "custom" (was "${rank}"). Remove hp/mp to let ${rank} auto-calc.`);
		rank = 'custom';
		const resources: Record<string, unknown> = {};
		if (fm['hp'] != null) resources['hp'] = { bonus: intOf(fm['hp'], errors, 'hp') ?? 0 };
		if (fm['mp'] != null) resources['mp'] = { bonus: intOf(fm['mp'], errors, 'mp') ?? 0 };
		system['resources'] = resources;
	}
	if (rank) system['rank'] = { value: rank };

	// --- affinities from human-friendly lists ---
	const affinity = buildAffinities(fm, errors, warnings);
	if (affinity) system['affinities'] = affinity;

	// --- derived defenses (bonuses) ---
	const derived: Record<string, unknown> = {};
	const def = (fm['defenses'] as Record<string, unknown> | undefined) ?? {};
	for (const [key, path] of [['def', 'def'], ['mdef', 'mdef'], ['init', 'init'], ['initiative', 'init']] as const) {
		const raw = def[key] ?? fm[key];
		if (raw != null) {
			const v = intOf(raw, errors, key);
			if (v != null) derived[path] = { bonus: v };
		}
	}
	if (Object.keys(derived).length) system['derived'] = derived;

	// --- traits (free text) ---
	if (fm['traits'] != null) {
		system['traits'] = { value: Array.isArray(fm['traits']) ? fm['traits'].join(', ') : String(fm['traits']) };
	}

	// --- villain / role / phases / multipart (boss & elite fields) ---
	if (fm['villain'] != null) {
		if (!includes(VILLAIN, fm['villain'])) errors.push(`villain "${String(fm['villain'])}" invalid. One of: ${VILLAIN.filter(Boolean).join(', ')} (or omit).`);
		else system['villain'] = { value: fm['villain'] };
	}
	if (fm['role'] != null) {
		if (!includes(ROLE, fm['role'])) errors.push(`role "${String(fm['role'])}" invalid. One of: ${ROLE.join(', ')}.`);
		else system['role'] = { value: fm['role'] };
	}
	if (fm['phases'] != null) {
		const v = intOf(fm['phases'], errors, 'phases');
		if (v != null && v < 1) errors.push('phases must be >= 1.');
		else if (v != null) system['phases'] = { value: v };
	}
	if (fm['multipart'] != null) system['multipart'] = { value: String(fm['multipart']) };

	// --- rank.replacedSoldiers (an elite/champion replaces N soldiers) ---
	if (fm['replacedSoldiers'] != null) {
		const v = intOf(fm['replacedSoldiers'], errors, 'replacedSoldiers');
		if (v != null && (v < 0 || v > 6)) errors.push('replacedSoldiers must be 0-6.');
		else if (v != null) system['rank'] = { ...(system['rank'] as object ?? {}), replacedSoldiers: v };
	}

	// --- study / equipment / therioforms / pronouns / fabula points ---
	if (fm['study'] != null) {
		const v = intOf(fm['study'], errors, 'study');
		if (v != null && (v < 0 || v > 3)) errors.push('study must be 0-3.');
		else if (v != null) system['study'] = { value: v };
	}
	if (typeof fm['useEquipment'] === 'boolean') system['useEquipment'] = { value: fm['useEquipment'] };
	if (fm['associatedTherioforms'] != null) system['associatedTherioforms'] = String(fm['associatedTherioforms']);
	if (fm['pronouns'] != null) mergeResource(system, 'pronouns', { name: String(fm['pronouns']) });
	if (fm['fp'] != null) {
		const v = intOf(fm['fp'], errors, 'fp');
		if (v != null) mergeResource(system, 'fp', { value: v });
	}

	// --- description from body ---
	const html = markdownToHtml(body);
	if (html) system['description'] = html;

	// --- embedded attacks (Basic Attack items) ---
	const attacks = buildAttacks(fm, resolve);
	errors.push(...attacks.errors);
	warnings.push(...attacks.warnings);

	if (errors.length) return { ok: false, errors, warnings };

	const base: Omit<FoundryDocument, 'flags'> = {
		name: name || deriveName(vaultId),
		type: 'npc',
		system,
		...(typeof fm['img'] === 'string' ? { img: fm['img'] } : {}),
		...(attacks.items.length ? { items: attacks.items } : {}),
	};
	return { ok: true, doc: withVaultFlag(base, vaultId), errors, warnings };
}

function buildAffinities(fm: Frontmatter, errors: string[], warnings: string[]): Record<string, unknown> | null {
	const groups: Record<string, number> = {
		vulnerabilities: AFFINITY.vulnerable,
		resistances: AFFINITY.resistant,
		immunities: AFFINITY.immune,
		absorbs: AFFINITY.absorb,
	};
	const out: Record<string, unknown> = {};
	let any = false;
	for (const [key, value] of Object.entries(groups)) {
		const list = fm[key];
		if (list == null) continue;
		for (const el of asArray(list)) {
			if (!includes(ELEMENTS, el)) {
				errors.push(`${key}: unknown element "${el}". One of: ${ELEMENTS.join(', ')}.`);
				continue;
			}
			if (out[el] != null) warnings.push(`element "${el}" set by multiple affinity lists; using last (${key}).`);
			out[el] = { base: value };
			any = true;
		}
	}
	return any ? out : null;
}

/** Merge into system.resources.<key> without clobbering an existing hp/mp pin. */
function mergeResource(system: Record<string, unknown>, key: string, value: Record<string, unknown>): void {
	const res = (system['resources'] as Record<string, unknown> | undefined) ?? {};
	res[key] = { ...((res[key] as object) ?? {}), ...value };
	system['resources'] = res;
}

function pick(obj: Frontmatter, keys: readonly string[]): Record<string, unknown> | null {
	const out: Record<string, unknown> = {};
	for (const k of keys) if (obj[k] != null) out[k] = obj[k];
	return Object.keys(out).length ? out : null;
}

function asArray(v: unknown): string[] {
	if (Array.isArray(v)) return v.map((x) => String(x));
	return String(v)
		.split(',')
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

function deriveName(vaultId: string): string {
	const tail = String(vaultId).split(/[:/\\]/).pop();
	return tail ? tail.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Unnamed NPC';
}
