# obsidian-to-foundry

Prep TTRPG actors as human-friendly markdown in Obsidian, push them into
Foundry VTT as real Actor documents. **Fabula Ultima (`projectfu`) NPCs first.**

See [`CLAUDE.md`](CLAUDE.md) for the concept and [`ROADMAP.md`](ROADMAP.md) for
the architecture and phased plan.

## Status

**Phase 1 — core mapper + CLI (done).** A markdown note with human-friendly
frontmatter becomes valid `projectfu` NPC JSON, validated against the system's
real DataModel schema. Transport (relay) and the Obsidian plugin come next.

## Install

```sh
npm install
```

## Usage

```sh
# print JSON to stdout
node src/cli.ts build examples/goblin-skirmisher.md

# write <slug>.json files into a directory
node src/cli.ts build examples/*.md --outdir dist
```

### Push to Foundry (relay)

Point `otf push` at a self-hosted [ThreeHats REST API relay](https://github.com/ThreeHats/foundryvtt-rest-api-relay):

```sh
export OTF_RELAY_URL=http://your-relay-host:3010   # your relay
export OTF_API_KEY=...                             # from the relay dashboard
export OTF_CLIENT_ID=...                           # a connected world (GET /clients)
node src/cli.ts push examples/*.md
```

Each push is an idempotent upsert: a deterministic Foundry `_id` is derived from
the note's `vaultId`, sent with the relay's `keepId`+`override` create — so
re-pushing replaces the same actor (attacks included), never duplicates.

**No relay yet?** Open `foundry/import-macro.js`, paste `otf build` output into
`docs`, and run it as a Script macro. Same idempotency, keyed on
`flags.obsidianToFoundry.vaultId`.

## NPC frontmatter reference

```yaml
---
fu-type: npc                 # document type (npc is the only one so far)
name: Goblin Skirmisher      # falls back to the note title
level: 5                     # 5–60
species: humanoid            # beast|construct|demon|elemental|humanoid|monster|plant|undead
rank: soldier                # soldier|elite|champion|companion|custom
attributes:                  # each an even die 6–12 (d6..d12)
  dex: 10
  ins: 8
  mig: 8
  wlp: 6
resistances: [earth]         # affinity tiers → base 1 / 2 / 3 / -1
immunities: [poison]
absorbs: [fire]
vulnerabilities: [ice]
# elements: physical air bolt dark earth fire ice light poison
traits: Cowardly, pack tactics
defenses: { def: 1, mdef: 0, init: 2 }   # added as derived bonuses
hp: 320                      # optional: pins exact HP/MP (forces rank "custom")
mp: 80                       # omit to let Foundry derive from attributes/level/rank
attacks:                     # embedded "Basic Attack" items
  - name: Rusty Dagger
    attributes: [dex, dex]   # [primary, secondary] accuracy attributes
    accuracy: 7              # accuracy bonus
    damage: 8               # damage bonus
    type: melee              # melee|ranged
    damageType: physical     # physical air bolt dark earth fire ice light poison untyped
    defense: def             # targeted defense (def|mdef|...); default def
    quality: "..."           # optional text; description also supported
img: icons/creatures/...webp
---
Markdown body becomes the actor description.
```

Only fields you provide are emitted — Foundry's DataModel fills every default.

## Develop

TypeScript, run directly via Node's native type-stripping — no build step.

```sh
node --test         # run the mapper tests
npm run typecheck   # tsc --noEmit (strict, erasable-syntax-only)
```

Add a system by implementing the `SystemMapper` interface (`src/core/types.ts`)
and registering it in `src/core/index.ts`.
