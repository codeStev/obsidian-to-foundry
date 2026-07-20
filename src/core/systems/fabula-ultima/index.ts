// Fabula Ultima (projectfu) system mapper. Dispatches on `fu-type` frontmatter
// to the right document mapper. NPCs first; character/party/stash and Items
// follow (see ROADMAP.md).
import type { MapInput, MapResult, SystemMapper } from '../../types.ts';
import { SYSTEM_ID } from './config.ts';
import { mapNpc } from './npc.ts';

const mappers: Record<string, (input: MapInput) => MapResult> = {
	npc: mapNpc,
};

export const fabulaUltima: SystemMapper = {
	id: SYSTEM_ID,

	map(input: MapInput): MapResult {
		const t = input.frontmatter['fu-type'] ?? input.frontmatter['type'] ?? 'npc';
		const type = String(t);
		const mapper = mappers[type];
		if (!mapper) {
			return {
				ok: false,
				errors: [`Unsupported fu-type "${type}". Supported: ${Object.keys(mappers).join(', ')}.`],
				warnings: [],
			};
		}
		return mapper(input);
	},
};
