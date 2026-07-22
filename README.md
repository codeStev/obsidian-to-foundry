# obsidian-to-foundry

[![CI](https://github.com/codeStev/obsidian-to-foundry/actions/workflows/ci.yml/badge.svg)](https://github.com/codeStev/obsidian-to-foundry/actions/workflows/ci.yml)

Prep TTRPG actors as human-friendly markdown in Obsidian, then push them into
[Foundry VTT](https://foundryvtt.com/) as real Actor documents — no more
hand-entering statblocks in Foundry's forms.

**First target: Fabula Ultima (`projectfu`) NPCs.** D&D 5e and more to follow.

> Journals are already well served (md-to-journal, lava-flow, …). The gap is
> **Actors and Items** — that's what this fills. See [`ROADMAP.md`](ROADMAP.md)
> for the architecture and plan.

---

## Contents

- [How it works](#how-it-works)
- [Status](#status)
- [Quick start](#quick-start)
- [Writing an NPC](#writing-an-npc) — full frontmatter reference
- [Getting it into Foundry](#getting-it-into-foundry)
  - [A. Obsidian plugin](#a-obsidian-plugin)
  - [B. CLI push](#b-cli-push)
  - [C. Paste-once macro (no relay)](#c-paste-once-macro-no-relay)
- [Self-hosting the relay](#self-hosting-the-relay)
- [Development](#development)
- [Design notes](#design-notes)

---

## How it works

One mapper, three front-ends, one transport:

```
 Obsidian note (frontmatter + body)
        │  app.metadataCache          gray-matter
        ▼                                 ▼
   ┌──────────────────────────────────────────┐
   │  core  (TypeScript, environment-agnostic) │   human-friendly frontmatter
   │  SystemMapper → Foundry document JSON     │   → verified projectfu schema
   └──────────────────────────────────────────┘
        │                                 │
   Obsidian plugin                     otf CLI
        │  push                            │  push
        ▼                                 ▼
   ┌──────────────────────────────────────────┐
   │  transport  RelayClient (idempotent)      │
   └──────────────────────────────────────────┘
        │  POST /create  (keepId + override)
        ▼
   ThreeHats REST API relay  ──ws──►  Foundry world
```

- **`core`** does the hard part — mapping readable frontmatter (`mig: 8`,
  `resistances: [earth]`) onto Foundry's deeply-nested, system-specific schema.
  It's pure and environment-agnostic: the CLI feeds it `gray-matter` output, the
  plugin feeds it Obsidian's `metadataCache`.
- **`transport`** upserts an actor with one relay call, keyed on a deterministic
  id (see [Design notes](#design-notes)).
- Foundry itself is reached via the maintained
  [ThreeHats REST API relay + module](https://github.com/ThreeHats/foundryvtt-rest-api)
  — no custom Foundry-side code to maintain.

## Status

| Capability | State |
|---|---|
| FU NPC mapper (stats, affinities, level/species/rank, HP·MP pinning, defenses, traits, description) | ✅ |
| Embedded attacks as `basic` items | ✅ |
| TypeScript `core` behind a `SystemMapper` interface (zero-build, strict) | ✅ |
| `otf build` / `otf push` CLI | ✅ |
| Relay transport — idempotent upsert | ✅ verified live |
| Obsidian plugin (push / copy, settings) | ✅ builds & typechecks |
| Standalone `basic` Items (attack notes pushed on their own) | ✅ verified live |
| Pull (Foundry → Obsidian): read-only mirror of character/party/stash/npc | ✅ verified live |
| Journals — note → one-page entry, folder → multi-page entry | ✅ verified live |
| Item types — all 23 projectfu Item types, **full schema** (embedded damage/resource/targeting/effects/cost/progress models) | ✅ |
| NPC full schema (villain/role/phases/multipart/study/…) | ✅ verified live |
| Compendium push (`--pack`, via execute-js) | ✅ verified live |
| Multi-world plugin (one vault → many worlds, folder-routed + cross-world push) | ✅ |
| D&D 5e | ⏳ next |

## Quick start

```sh
npm install
node --test                                   # mapper + transport tests
node src/cli.ts build examples/goblin-skirmisher.md   # markdown → Foundry JSON
```

Node 20.18+/22.6+ or newer runs the TypeScript directly (native type stripping);
this repo is developed on Node 26. No build step.

## Writing an NPC

A note is YAML frontmatter (the stats) plus a markdown body (the description).
Only fields you provide are emitted — Foundry's DataModel fills every default.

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
#   elements: physical air bolt dark earth fire ice light poison
traits: Cowardly, pack tactics
defenses: { def: 1, mdef: 0, init: 2 }   # added as derived bonuses
hp: 320                      # optional: pins exact HP/MP (forces rank "custom")
mp: 80                       # omit to let Foundry derive from attributes/level/rank
attacks: ["[[Rusty Dagger]]", "[[Thrown Rock]]"]   # links to attack notes (below)
id: my-stable-id             # optional: pins the idempotency key (else the note path)
img: icons/creatures/....webp
---
The markdown body becomes the actor's description.
```

Every note that should become a document **must declare `fu-type`**. Notes
without it (attack notes, prose) are skipped — which is what makes folder
pushes safe. Invalid input is rejected precisely
(e.g. `attributes.dex = 7 must be an even number in 6-12`).

### Attacks as reusable notes

Instead of writing verbose inline attack objects, point `attacks` at their own
notes and reuse them across NPCs:

```yaml
# Attacks/Rusty Dagger.md
fu-type: basic           # makes the note pushable on its own too (see below)
attributes: [dex, dex]   # [primary, secondary] accuracy attributes
accuracy: 7              # accuracy bonus
damage: 8                # damage bonus
type: melee              # melee|ranged
damageType: physical     # elements + untyped
defense: def             # targeted defense (def|mdef|...); default def
quality: "..."           # optional
---
The body becomes the attack's description.
```

Then `attacks: ["[[Rusty Dagger]]", "[[Thrown Rock|Hurled Stone]]"]` (alias
overrides the name). Inline objects still work for one-offs. The plugin
resolves links via Obsidian's link graph; the CLI resolves them against the
vault (`--vault`, default cwd).

An attack note carries `fu-type: basic`, so the same note is **also pushable on
its own** — pushing it (or a folder of them) creates a standalone `basic`
Foundry **Item** (a shared compendium of attacks), independent of any NPC that
embeds it. Same note, two uses: embedded via a link, or pushed directly.

See `examples/` for a soldier (`goblin-skirmisher.md`, inline attacks), a
custom-HP boss (`emberwyrm-boss.md`), and a link-based NPC (`goblin-raider.md`
with `Attacks/`).

## Item types

Any note with one of these `fu-type`s becomes a standalone Foundry **Item**
(push it, or a whole folder). Only the fields you provide are emitted; Foundry's
DataModel fills every default.

| Group | `fu-type` | Common fields |
|---|---|---|
| Attacks | `basic` | `attributes` `accuracy` `damage` `type` `damageType` `defense` `quality` |
| Equipment | `weapon` · `customWeapon` · `armor` · `shield` · `accessory` | `cost` `quality` `martial` `def` `mdef` `init`; weapons/shields add `attributes` `accuracy` `damage` `category` `hands` `damageType`; armor `def`/`mdef` take a `defAttribute` |
| Consumables & loot | `consumable` · `treasure` · `project` | `ipCost` `subtype`; `cost` `quantity` `origin`; `potency` `area` `flawed` |
| Abilities & spells | `spell` · `skill` · `heroic` · `miscAbility` | `attributes` `defense` `class` `duration` `mpCost` `opportunity` `traits`; skills use plain-text `accuracy`; `requirement`; `hasClock` |
| Classes & features | `class` · `classFeature` · `optionalFeature` · `ritual` | `level`, benefit flags (`mp`/`hp`/`ip`, `martials`, `rituals`); `featureType`; rituals add `attributes` `modifier` `potency` `area` |

Plus the niche types `rule` · `behavior` · `effect` · `hoplosphere` ·
`mnemosphere` · `mnemosphereReceptacle` — **all 23 projectfu Item types** are
covered. Most items also take `summary`, `source`, `showTitleCard`, `img`, and a
markdown body → `description`, and the deep **embedded sub-models** are mappable
too — a spell/skill's `cost`, `resource`, `targeting`, `effects`, `damage`,
`impdamage`, `rollInfo`, and progress clocks. Invalid enum values are rejected
with a precise message.

For a fully-populated, commented example of **every** type, see the vault's
`_Templates/` folder (generated by the setup). The technosphere spheres
(`hoplosphere`/`mnemosphere*`) map their scalar fields; their registered
subtypes / slotted contents are finished on the sheet.

> **`classFeature`/`optionalFeature` are effectively sheet-only.** They're
> registered-subtype containers (arcanum, alchemy, magitech, verse, dance, …) —
> Foundry only creates one given a valid `featureType` *and* full type-specific
> `data`, which isn't practical to author in markdown. The mapper builds the
> shell and warns; create these on the sheet.

## Journals

A note can also become a **JournalEntry**. Add `type: journal` (the body is the
page content — markdown is rendered to HTML):

```yaml
---
type: journal
name: Tavern Rumors     # falls back to the note title
---
The barkeep leans in close.

- A **caravan** went missing on the coast road.
```

- **One note → a one-page entry:** just push it (`otf push note.md`, or the
  plugin's *Push note to Foundry*).
- **A folder → one multi-page entry** (a page per note): `otf push --journal
  <dir> [--name "Entry"]`, or right-click the folder → *Push folder as one
  Journal Entry*. Notes here don't need `type: journal`.

Re-pushing is idempotent — pages are replaced, not duplicated. (Ours is a
lightweight path; for wikilink→@UUID conversion and image upload, `md-to-journal`
is the richer tool.)

## Getting it into Foundry

### A. Obsidian plugin

The intended workflow — push the note you're editing.

1. Build the plugin: `cd plugin && npm install && npm run build`.
2. Copy `plugin/manifest.json` and `plugin/main.js` into your vault at
   `<vault>/.obsidian/plugins/obsidian-to-foundry/` (or symlink the folder).
3. Enable **Obsidian to Foundry** in Settings → Community plugins.
4. In its settings, fill **Relay URL** + **API key**, then add one or more
   **Worlds** — each a *name + vault folder + Client ID* (use **Test relay** to
   list connected worlds and copy each id). One relay, many worlds.
5. Open a note and run **Push active note to its world** (ribbon ⚔) — it targets
   the world whose folder the note lives under. Also: **Push active note to
   world…** (pick any world — copy an entity between worlds, or push shared
   content), **Push all notes in current folder**, right-click a folder →
   **Push folder to Foundry / to world…**, and **Copy Foundry JSON to clipboard**.
   Folder pushes **mirror the vault subfolders into Foundry sidebar folders**
   (per document type, nested, rooted at the pushed folder; requires execute-js).
6. To mirror Foundry-owned actors the other way, run **Pull actors from a world**
   or **Refresh this note from Foundry** — see [Pulling actors](#pulling-actors-from-foundry-read-only-mirror).

**Multiple worlds, one vault.** Keeping one vault per game system? Configure a
world per campaign (each mapped to a top-level folder). A note pushes to its
folder's world automatically; *Push to world…* overrides that. A shared
`Library/` folder (under no world) holds author-once content you push into any
world. See the generated vault README for a full layout.

### B. CLI push

```sh
export OTF_RELAY_URL=http://your-relay-host:3010
export OTF_API_KEY=...          # relay dashboard
export OTF_CLIENT_ID=...        # a connected world; GET /clients lists them
node src/cli.ts push examples --vault examples   # a whole folder; links resolved
```

Directories are expanded to every `.md` inside; notes without `fu-type` (attack
notes, prose) are skipped.

### C. Paste-once macro (no relay)

Zero infrastructure. `node src/cli.ts build note.md`, then open
`foundry/import-macro.js`, paste the JSON into `docs`, and run it as a Script
macro. Same idempotency (keyed on `flags.obsidianToFoundry.vaultId`); it
full-replaces embedded items so re-running keeps attacks in sync.

## Pulling actors from Foundry (read-only mirror)

Some actors are **edited inside Foundry** — players level up and spend resources
on their own sheets; the party and stash are Foundry-side aggregations. Pushing
those from Obsidian would clobber live state, so instead you **pull** them:
one-directional, Foundry → Obsidian, read-only.

- **`character`, `party`, `stash`** are pull-only (pushing them is refused).
- **`npc`** you author in Obsidian and push; you can *also* pull it to view its
  live Foundry state.

Each pulled actor becomes `Actors/<type>/<name>.md`. The tool owns exactly one
fenced region and a few frontmatter keys (`fu-type`, `name`, `foundry-uuid`,
`foundry-synced`); **your own prose and frontmatter are preserved** on every
re-pull, so a pulled note is a safe place to keep session links and GM notes:

```markdown
---
campaign: coastal-run        # your keys — untouched
fu-type: character           # managed
name: Aline                  # managed
foundry-uuid: Actor.HzVI…    # managed — the re-pull key
foundry-synced: 2026-07-21T… # managed
---
My own backstory + [[session-3]] notes live here, above the block.

<!-- otf:foundry-state -->
_Synced from Foundry — regenerated on each pull; edits inside are overwritten._

## Aline — level 5 character
**Attributes** DEX d8 · INS d8 · MIG d10 · WLP d8
**HP** 30/55 · **MP** 20/45 · …
<!-- /otf -->
```

Party notes link their members as `[[Name]]`, so the whole roster is navigable
in Obsidian.

**Plugin:** *Pull actors from Foundry* (imports the types set in settings) and
*Refresh this note from Foundry* (re-pulls the active note by its `foundry-uuid`).
Configure **Pull folder** and **Pull types** in settings.

**CLI:**

```sh
export OTF_RELAY_URL=http://your-relay-host:3010 OTF_API_KEY=… OTF_CLIENT_ID=…
node src/cli.ts pull --type character,party,stash --outdir vault/Actors
```

> `/get` returns Foundry's *stored* data, so derived values (HP/MP max, combat
> defenses) aren't in the payload — the renderer recomputes max from the model
> formula and shows stored values otherwise.

## Compendium packs

By default everything is pushed into the **world**. To build a reusable
**compendium** (a bestiary, an item catalogue) instead, target a pack:

```sh
node src/cli.ts push examples/Items --pack world.my-bestiary
```

or set **Compendium pack** in the plugin settings and run *Push active note to
compendium*. Upserts are idempotent (delete-by-id then create with keepId), so
re-pushing updates in place.

> The relay's `/create` can't target a compendium, so pack pushes run a tiny
> upsert script through the relay's **`/execute-js`** endpoint. That endpoint is
> **disabled by default** — a GM must enable *execute-js* in the ThreeHats REST
> API module settings. The target pack must exist and be unlocked.

## Importing a system's content (`otf import`)

A Foundry system ships its compendium content as JSON, and it's the same schema
this tool maps — so you can pull the whole catalogue into Obsidian as editable,
re-pushable notes:

```sh
node src/cli.ts import <system>/src/packs --outdir <vault>/Compendiums/projectfu
```

Each pack document becomes a `fu-type` note (organized by pack), inverse-mapped
from `system.*` back to human-friendly frontmatter and validated by round-trip.
Pure-mechanics docs (ActiveEffects, qualities, rolltables) are skipped. For
projectfu this yields ~760 notes (weapons, armor, spells, skills, heroic skills,
classes, features, NPCs, handouts…).

> ⚠️ **This is the game system's copyrighted content.** Importing it into your
> own vault for your own use (you own the game, you run the system) is fine, but
> **don't redistribute the generated notes.** The importer *code* is MIT; the
> *content* it produces is not yours to publish.

## Self-hosting the relay

The plugin/CLI talk to a self-hosted
[ThreeHats REST API relay](https://github.com/ThreeHats/foundryvtt-rest-api-relay)
(SQLite, no external DB). Minimal compose service:

```yaml
services:
  foundry-rest-relay:
    image: threehats/foundryvtt-rest-api-relay:latest
    container_name: foundry-rest-relay
    restart: unless-stopped
    mem_limit: 2g                 # runs headless Chrome
    environment:
      - APP_ENV=production
      - PORT=3010
      - DB_TYPE=sqlite
    volumes:
      - foundry-rest-relay-data:/app/data   # use a NAMED volume, not a bind mount
    ports:
      - "3010:3010"
volumes:
  foundry-rest-relay-data:
```

Then: open `http://<host>:3010` → sign up → copy the API key; install the
[Foundry module](https://github.com/ThreeHats/foundryvtt-rest-api/releases/latest/download/module.json)
in your world and point it at the relay with that key.

> Note: some storage backends pin file ownership and ignore `chmod`. If the
> relay logs `permission denied` on `/app/data`, use a **Docker named volume**
> (as above) rather than a host bind mount.

## Development

```sh
node --test              # core mapper + transport tests (mocked relay)
npm run typecheck        # tsc --noEmit (strict, erasableSyntaxOnly)
cd plugin && npm run build   # bundle the Obsidian plugin (esbuild)
```

Layout:

```
src/core/          mapper — types.ts (SystemMapper), util.ts, index.ts (registry)
  systems/fabula-ultima/   config.ts (enums), npc.ts, attacks.ts, index.ts
src/transport/     RelayClient + deterministic foundry-id (pure JS)
src/cli.ts         otf build / otf push
plugin/            Obsidian plugin (reuses ../src/core + ../src/transport)
foundry/           paste-once import macro
tests/             node:test golden + transport tests
examples/          sample NPC notes
```

Add a system by implementing `SystemMapper` (`src/core/types.ts`) and
registering it in `src/core/index.ts`.

## Design notes

- **Idempotent upsert.** Each push derives a stable 16-char Foundry `_id` from
  the note's `vaultId` (pure-JS hash) and sends it with the relay's
  `keepId`+`override` create. Same note → same actor id → replaced in place,
  never duplicated — and embedded attacks stay in sync in one call.
- **Only non-defaults are emitted.** `projectfu` uses DataModels, so
  `Actor.create()` fills every default; the mapper stays minimal and readable.
- **Environment-agnostic core.** No Node- or Obsidian-specific imports in
  `core`/`transport`; the transport's `fetch` is injectable (the plugin wraps
  Obsidian's `requestUrl` to avoid CORS).

## License

MIT.
