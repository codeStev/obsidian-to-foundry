// Standalone Item mappers. A note with `fu-type: basic` becomes a real Foundry
// `basic` Item (Fabula Ultima's "Basic Attack"), reusing the same field builder
// as embedded NPC attacks — so an attack note can be BOTH a reusable Item and a
// link target for NPCs. More item types (weapon, armor, …) follow.
import type { MapInput, MapResult } from '../../types.ts';
import { withVaultFlag } from '../../util.ts';
import { buildBasicItem } from './attacks.ts';

export function mapBasicItem({ frontmatter: fm, body, vaultId, name }: MapInput): MapResult {
	const errors: string[] = [];
	const warnings: string[] = [];

	const itemName = fm['name'] != null ? String(fm['name']) : (name ?? '');
	if (!itemName) errors.push('Missing item name (add a "name", or push from a named note).');

	const item = buildBasicItem(itemName || 'Item', fm, body, 'item', errors, warnings);
	if (errors.length || !item) return { ok: false, errors, warnings };

	const doc = withVaultFlag({ name: item.name, type: 'basic', system: item.system, ...(item.img ? { img: item.img } : {}) }, vaultId, 'Item');
	return { ok: true, doc, errors, warnings };
}
