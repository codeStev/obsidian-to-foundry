// Fabula Ultima (projectfu) system mapper. Dispatches on `fu-type` frontmatter
// to the right document mapper. NPCs first; character/party/stash and Items
// follow (see ROADMAP.md).
import type { MapInput, MapResult, PullInput, PullResult, SystemMapper } from '../../types.ts';
import { mapHeroic, mapMiscAbility, mapSkill, mapSpell } from './abilities.ts';
import { SYSTEM_ID } from './config.ts';
import { mapConsumable, mapProject, mapTreasure } from './consumables.ts';
import { mapAccessory, mapArmor, mapCustomWeapon, mapShield, mapWeapon } from './equipment.ts';
import { mapClass, mapClassFeature, mapOptionalFeature, mapRitual } from './features.ts';
import { importDoc } from './import.ts';
import { mapBasicItem } from './item.ts';
import { mapBehavior, mapEffect, mapHoplosphere, mapMnemosphere, mapMnemosphereReceptacle, mapRule } from './misc-items.ts';
import { mapNpc } from './npc.ts';
import { renderActor } from './reverse.ts';

const mappers: Record<string, (input: MapInput) => MapResult> = {
	npc: mapNpc,
	basic: mapBasicItem,
	// equipment
	weapon: mapWeapon,
	customWeapon: mapCustomWeapon,
	armor: mapArmor,
	shield: mapShield,
	accessory: mapAccessory,
	// consumables & loot
	consumable: mapConsumable,
	treasure: mapTreasure,
	project: mapProject,
	// abilities & spells
	spell: mapSpell,
	skill: mapSkill,
	heroic: mapHeroic,
	miscAbility: mapMiscAbility,
	// classes & features
	class: mapClass,
	classFeature: mapClassFeature,
	optionalFeature: mapOptionalFeature,
	ritual: mapRitual,
	// niche / optional-rule types
	rule: mapRule,
	behavior: mapBehavior,
	effect: mapEffect,
	hoplosphere: mapHoplosphere,
	mnemosphere: mapMnemosphere,
	mnemosphereReceptacle: mapMnemosphereReceptacle,
};

export const fabulaUltima: SystemMapper = {
	id: SYSTEM_ID,

	map(input: MapInput): MapResult {
		// Require an explicit fu-type. Notes without one (attack/item notes,
		// prose) are skipped, not errored — so folder pushes ignore them.
		const t = input.frontmatter['fu-type'];
		if (t == null) {
			return { ok: false, skipped: true, errors: ['note has no "fu-type"; skipped'], warnings: [] };
		}
		const type = String(t);
		const mapper = mappers[type];
		if (!mapper) {
			// Pull-only actor types have no forward mapper by design — refuse a push
			// with a clear message rather than a generic "unsupported".
			if (PULL_ONLY.has(type)) {
				return { ok: false, errors: [`fu-type "${type}" is pull-only (edited in Foundry); it cannot be pushed.`], warnings: [] };
			}
			return {
				ok: false,
				errors: [`Unsupported fu-type "${type}". Supported: ${Object.keys(mappers).join(', ')}.`],
				warnings: [],
			};
		}
		return mapper(input);
	},

	render(input: PullInput): PullResult {
		return renderActor(input);
	},

	importDoc,
};

// Edited inside Foundry — pulled read-only, never pushed (see ROADMAP Phase R).
const PULL_ONLY = new Set(['character', 'party', 'stash']);
