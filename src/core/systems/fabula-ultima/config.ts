// Enums (as const arrays + derived union types) and constants for the projectfu
// (Fabula Ultima) system, verified against the system's own DataModels and
// compendium sources (foundry-plugins/fabula-ultima/module/documents/**).

export const SYSTEM_ID = 'projectfu';

export const ATTRIBUTES = ['dex', 'ins', 'mig', 'wlp'] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

// Attribute dice: even, 6..12 (d6..d12).
export const ATTR_MIN = 6;
export const ATTR_MAX = 12;

export const SPECIES = ['beast', 'construct', 'demon', 'elemental', 'humanoid', 'monster', 'plant', 'undead'] as const;
export type Species = (typeof SPECIES)[number];

export const RANKS = ['soldier', 'elite', 'champion', 'companion', 'custom'] as const;
export type Rank = (typeof RANKS)[number];

export const VILLAIN_TYPES = ['', 'minor', 'major', 'supreme'] as const;

export const ELEMENTS = ['physical', 'air', 'bolt', 'dark', 'earth', 'fire', 'ice', 'light', 'poison'] as const;
export type Element = (typeof ELEMENTS)[number];

// Affinity base values in the schema.
export const AFFINITY = {
	vulnerable: -1,
	none: 0,
	resistant: 1,
	immune: 2,
	absorb: 3,
} as const;

export const LEVEL_MIN = 5;
export const LEVEL_MAX = 60;

// --- Weapon / equipment enums ---
export const WEAPON_TYPES = ['melee', 'ranged'] as const;
export type WeaponType = (typeof WEAPON_TYPES)[number];

export const WEAPON_CATEGORIES = ['arcane', 'bow', 'brawling', 'dagger', 'firearm', 'flail', 'heavy', 'spear', 'sword', 'thrown'] as const;
export type WeaponCategory = (typeof WEAPON_CATEGORIES)[number];

export const HANDEDNESS = ['one-handed', 'two-handed'] as const;
export type Handedness = (typeof HANDEDNESS)[number];

// damageTypes = affinity elements + "untyped".
export const DAMAGE_TYPES = [...ELEMENTS, 'untyped'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

// Attack's targeted defense. Usually def/mdef; attribute-based defenses exist too.
export const DEFENSES = ['def', 'mdef', 'dex', 'ins', 'mig', 'wlp'] as const;
export type Defense = (typeof DEFENSES)[number];

// --- spell / ritual / project enums ---
export const POTENCY = ['minor', 'medium', 'major', 'extreme'] as const;
export const AREA = ['individual', 'small', 'large', 'huge'] as const;
export const USES = ['consumable', 'permanent'] as const;
export const DURATION = ['instantaneous', 'scene', 'special'] as const;

// --- shared sub-model enums (damage/resource/targeting/effects) ---
export const RESOURCES = ['hp', 'mp', 'ip', 'fp', 'exp', 'zenit'] as const;
export const TARGETING_RULES = ['self', 'single', 'multiple', 'weapon', 'special'] as const;
export const EFFECT_DURATION = ['none', 'startOfTurn', 'endOfTurn', 'endOfRound', 'endOfScene', 'rest'] as const;
export const EFFECT_TRACKING = ['self', 'source'] as const;
export const IMPROVISED_TYPES = ['minor', 'heavy', 'massive'] as const;

// --- npc-specific enums ---
export const VILLAIN = ['', 'minor', 'major', 'supreme'] as const;
export const ROLE = ['custom', 'brute', 'hunter', 'mage', 'saboteur', 'sentinel', 'support', 'baseline'] as const;
