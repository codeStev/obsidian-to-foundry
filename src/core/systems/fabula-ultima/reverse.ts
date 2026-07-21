// Reverse (Pull) direction for Fabula Ultima: turn a Foundry actor's *source*
// document (as returned by the relay's /get) into readable markdown for a
// pull-only mirror note. character/party/stash are edited in Foundry and never
// pushed back (see ROADMAP Phase R); npc can be pulled to view live state.
//
// /get returns stored source, so derived fields (hp.max, defenses) are absent.
// Where cheap, we recompute a max from the model's own formula; otherwise we
// render the stored values as-is.
import type { PullInput, PullResult } from '../../types.ts';
import { htmlToMarkdown } from '../../util.ts';
import { ATTRIBUTES, ELEMENTS } from './config.ts';

const AFFINITY_LABEL: Record<string, string> = { '-1': 'vulnerable', '1': 'resistant', '2': 'immune', '3': 'absorb' };

export function renderActor({ doc, resolveUuid }: PullInput): PullResult {
	const warnings: string[] = [];
	const name = str(doc['name']);
	const subType = str(doc['type']);
	if (!name) return { ok: false, errors: ['pulled document has no name'], warnings };
	const system = obj(doc['system']);

	let body: string;
	switch (subType) {
		case 'character':
			body = renderCharacter(name, system, doc);
			break;
		case 'npc':
			body = renderNpc(name, system, doc);
			break;
		case 'party':
			body = renderParty(name, system, resolveUuid);
			break;
		case 'stash':
			body = renderStash(name, system, doc);
			break;
		default:
			return { ok: false, errors: [`cannot render actor subtype "${subType || '?'}"`], warnings };
	}

	const frontmatter: Record<string, unknown> = {
		'fu-type': subType,
		name,
		'foundry-uuid': `Actor.${str(doc['_id'])}`,
		'foundry-synced': new Date().toISOString(),
	};
	return { ok: true, frontmatter, body, name, subType, errors: [], warnings };
}

// --- per-subtype -----------------------------------------------------------

function renderCharacter(name: string, system: Record<string, unknown>, doc: Record<string, unknown>): string {
	const lvl = num(obj(system['level'])['value']);
	const res = obj(system['resources']);
	const lines = [heading(name, 'character', lvl), attrLine(system)];

	const hp = obj(res['hp']);
	const mp = obj(res['mp']);
	const ip = obj(res['ip']);
	const bar = [
		resource('HP', num(hp['value']), computedMax(system, 'mig', num(hp['bonus']))),
		resource('MP', num(mp['value']), computedMax(system, 'wlp', num(mp['bonus']))),
		resource('IP', num(ip['value']), 6 + (num(ip['bonus']) ?? 0)),
		stat('Zenit', num(obj(res['zenit'])['value'])),
		stat('FP', num(obj(res['fp'])['value'])),
		stat('EXP', num(obj(res['exp'])['value'])),
	].filter(Boolean);
	if (bar.length) lines.push(bar.join(' · '));

	const identity = [
		labelled('Identity', str(obj(res['identity'])['name'])),
		labelled('Pronouns', str(obj(res['pronouns'])['name'])),
		labelled('Theme', str(obj(res['theme'])['name'])),
		labelled('Origin', str(obj(res['origin'])['name'])),
	].filter(Boolean);
	if (identity.length) lines.push(identity.join(' · '));

	pushIf(lines, affinityLine(system));
	pushIf(lines, bondsLine(system));
	pushIf(lines, itemsSection(doc));
	pushIf(lines, descriptionSection(system));
	return joinBlocks(lines);
}

function renderNpc(name: string, system: Record<string, unknown>, doc: Record<string, unknown>): string {
	const lvl = num(obj(system['level'])['value']);
	const lines = [heading(name, 'npc', lvl)];

	const tags = [
		labelled('Species', str(obj(system['species'])['value'])),
		labelled('Rank', str(obj(system['rank'])['value'])),
		labelled('Villain', str(obj(system['villain'])['value'])),
	].filter(Boolean);
	if (tags.length) lines.push(tags.join(' · '));

	pushIf(lines, attrLine(system));
	const res = obj(system['resources']);
	const bar = [resource('HP', num(obj(res['hp'])['value'])), resource('MP', num(obj(res['mp'])['value']))].filter(Boolean);
	if (bar.length) lines.push(bar.join(' · '));

	pushIf(lines, affinityLine(system));
	pushIf(lines, labelled('Traits', str(obj(system['traits'])['value'])));
	pushIf(lines, itemsSection(doc));
	pushIf(lines, descriptionSection(system));
	return joinBlocks(lines);
}

function renderParty(name: string, system: Record<string, unknown>, resolveUuid?: (uuid: string) => string | undefined): string {
	const lines = [`## ${name} — party`];
	pushIf(lines, labelled('Type', str(system['groupType'])));
	pushIf(lines, stat('Zenit', num(obj(obj(system['resources'])['zenit'])['value'])) || '');

	const members = arr(system['characters']);
	const companions = arr(system['companions']);
	pushIf(lines, refList('Members', members, resolveUuid));
	pushIf(lines, refList('Companions', companions, resolveUuid));

	const adversaries = arr(system['adversaries']);
	if (adversaries.length) {
		const rows = adversaries.map((a) => {
			const o = obj(a);
			const meta = [str(o['rank']), str(o['species'])].filter(Boolean).join(', ');
			return `- ${str(o['name']) || str(o['uuid'])}${meta ? ` _(${meta})_` : ''}`;
		});
		lines.push(`### Adversaries encountered\n${rows.join('\n')}`);
	}

	const tracks = arr(system['tracks']);
	if (tracks.length) {
		const rows = tracks.map((t) => {
			const o = obj(t);
			const cur = num(o['current']);
			const max = num(o['max']);
			const prog = cur != null && max != null ? ` ${cur}/${max}` : '';
			return `- ${str(o['name']) || 'clock'}${prog}`;
		});
		lines.push(`### Clocks\n${rows.join('\n')}`);
	}

	pushIf(lines, descriptionSection(system));
	pushIf(lines, section('Notes', htmlToMarkdown(system['notes'])));
	return joinBlocks(lines);
}

function renderStash(name: string, system: Record<string, unknown>, doc: Record<string, unknown>): string {
	const lines = [`## ${name} — stash`];
	const meta = [
		system['merchant'] === true ? 'Merchant' : '',
		stat('Zenit', num(obj(obj(system['resources'])['zenit'])['value'])),
	].filter(Boolean);
	if (meta.length) lines.push(meta.join(' · '));

	const rates = obj(system['rates']);
	const rateLine = [labelled('Recharge rate', numStr(rates['recharge'])), labelled('Item rate', numStr(rates['item']))].filter(Boolean);
	if (rateLine.length) lines.push(rateLine.join(' · '));

	pushIf(lines, itemsSection(doc, 'Inventory'));
	pushIf(lines, descriptionSection(system));
	return joinBlocks(lines);
}

// --- shared pieces ---------------------------------------------------------

function heading(name: string, kind: string, level: number | undefined): string {
	return `## ${name} — ${level != null ? `level ${level} ` : ''}${kind}`;
}

function attrLine(system: Record<string, unknown>): string {
	const a = obj(system['attributes']);
	const parts = ATTRIBUTES.map((k) => {
		const base = num(obj(a[k])['base']);
		return base != null ? `${k.toUpperCase()} d${base}` : null;
	}).filter((p): p is string => p != null);
	return parts.length ? `**Attributes** ${parts.join(' · ')}` : '';
}

function affinityLine(system: Record<string, unknown>): string {
	const aff = obj(system['affinities']);
	const parts: string[] = [];
	for (const el of ELEMENTS) {
		const base = num(obj(aff[el])['base']);
		const label = base != null ? AFFINITY_LABEL[String(base)] : undefined;
		if (label) parts.push(`${el} _(${label})_`);
	}
	return parts.length ? `**Affinities** ${parts.join(', ')}` : '';
}

function bondsLine(system: Record<string, unknown>): string {
	const bonds = arr(system['bonds']);
	if (!bonds.length) return '';
	const rows = bonds.map((b) => {
		const o = obj(b);
		const emotions = [...arr(o['admInf']), ...arr(o['loyMis']), ...arr(o['affHat'])].map(String).filter(Boolean);
		const feelings = emotions.length ? ` _(${emotions.join(', ')})_` : '';
		return `- ${str(o['name']) || 'bond'}${feelings}`;
	});
	return `### Bonds\n${rows.join('\n')}`;
}

function itemsSection(doc: Record<string, unknown>, title = 'Items'): string {
	const items = arr(doc['items']);
	if (!items.length) return '';
	const byType = new Map<string, string[]>();
	for (const it of items) {
		const o = obj(it);
		const type = str(o['type']) || 'item';
		const list = byType.get(type) ?? [];
		list.push(str(o['name']) || 'unnamed');
		byType.set(type, list);
	}
	const rows: string[] = [];
	for (const [type, names] of [...byType].sort((a, b) => a[0].localeCompare(b[0]))) {
		for (const n of names.sort()) rows.push(`- **${n}** _(${type})_`);
	}
	return `### ${title}\n${rows.join('\n')}`;
}

function descriptionSection(system: Record<string, unknown>): string {
	return section('Description', htmlToMarkdown(system['description']));
}

// --- tiny formatters -------------------------------------------------------

function section(title: string, content: string): string {
	return content.trim() ? `### ${title}\n${content.trim()}` : '';
}

function labelled(label: string, value: string): string {
	return value ? `**${label}** ${value}` : '';
}

function stat(label: string, value: number | undefined): string {
	return value != null ? `**${label}** ${value}` : '';
}

function resource(label: string, value: number | undefined, max?: number): string {
	if (value == null) return '';
	return max != null ? `**${label}** ${value}/${max}` : `**${label}** ${value}`;
}

/** Render a list of actor uuids as `[[Name]]` links where resolvable, else raw. */
function refList(label: string, uuids: unknown[], resolveUuid?: (uuid: string) => string | undefined): string {
	const ids = uuids.map(String).filter(Boolean);
	if (!ids.length) return '';
	const refs = ids.map((u) => {
		const n = resolveUuid?.(u);
		return n ? `[[${n}]]` : `\`${u}\``;
	});
	return `**${label}** (${ids.length}): ${refs.join(', ')}`;
}

/** Character HP/MP max from the model formula (attr die ×5 + level + bonus). */
function computedMax(system: Record<string, unknown>, attrKey: string, bonus: number | undefined): number | undefined {
	const base = num(obj(obj(system['attributes'])[attrKey])['base']);
	const level = num(obj(system['level'])['value']);
	if (base == null || level == null) return undefined;
	return base * 5 + level + (bonus ?? 0);
}

function pushIf(lines: string[], s: string): void {
	if (s) lines.push(s);
}

function joinBlocks(lines: string[]): string {
	return lines.filter(Boolean).join('\n\n');
}

// --- source-data accessors -------------------------------------------------

function obj(v: unknown): Record<string, unknown> {
	return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function arr(v: unknown): unknown[] {
	return Array.isArray(v) ? v : [];
}
function num(v: unknown): number | undefined {
	return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}
function str(v: unknown): string {
	return typeof v === 'string' ? v : '';
}
function numStr(v: unknown): string {
	return typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
}
