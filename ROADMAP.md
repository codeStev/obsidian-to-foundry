# Roadmap & Architecture — Obsidian → Foundry (Actors & Items)

Companion to `CLAUDE.md`. `CLAUDE.md` holds the concept and scope; this file
holds the concrete architecture and the risk-ordered build plan.

## Correction to the original transport assumption

`CLAUDE.md` says the Obsidian plugin "POSTs finished document JSON to the
Foundry module." A Foundry module runs **client-side in the browser** and
Foundry exposes **no inbound HTTP API**, so a module cannot receive a POST.
The community solves this with a **relay**: the module connects *out* over
WebSocket to a relay server; external tools call the relay's REST API.

Because Foundry here runs on a **tailnet server** (not local), a shared
filesystem file-drop isn't available and the public relay is undesirable
(data would leave the tailnet). Chosen transport:

**Self-hosted relay on the tailnet**, reusing
[`ThreeHats/foundryvtt-rest-api`](https://github.com/ThreeHats/foundryvtt-rest-api)
+ its relay where it fits; a thin custom bridge only if the API falls short.

## Architecture

Monorepo (npm/pnpm workspaces). The mapper — the only genuinely hard part —
is isolated from Obsidian, Node, and the transport so it can be validated
alone.

```
packages/
  core/              pure TS, no Obsidian/Node/transport deps
    types.ts         FoundryActorData, FoundryItemData, doc envelope w/ flags.vaultId
    mapper.ts        SystemMapper interface + registry
    mappers/
      fabula-ultima/ first implementation
    validate.ts      structured ValidationResult
  cli/               thin Node wrapper: gray-matter -> core -> JSON / push
  transport/         relay client: create-or-update keyed on vaultId
  obsidian-plugin/   metadataCache -> core -> transport, UI, settings
foundry-module/      only if ThreeHats' API can't do what we need
```

`core` takes **already-parsed frontmatter objects**, so it's environment
agnostic: the CLI feeds it `gray-matter` output, the plugin feeds it
`app.metadataCache` output. No duplicated parsing.

### SystemMapper interface (sketch)

```ts
interface SystemMapper {
  id: string;                                   // e.g. "projectfu"
  mapActor(fm: Frontmatter, ctx: Ctx): Result<FoundryActorData>;
  mapItem(fm: Frontmatter, ctx: Ctx): Result<FoundryItemData>;
  validate(fm: Frontmatter): ValidationResult;  // surfaced before push
}
```

### Cross-cutting decisions

- **Idempotency**: every doc carries `flags.obsidianToFoundry.vaultId`
  (vault path, or an explicit frontmatter `id`). Push = search by that flag,
  then update-or-create. Re-push updates, never duplicates.
- **Validation**: mappers return structured errors. CLI prints them; plugin
  surfaces them inline before allowing a push.
- **Testing**: golden-file tests in `core` (fixture frontmatter → expected
  JSON) are the backbone. One thin integration test exercises the relay path
  against a dev world.

## Roadmap (risk-ordered)

### Phase 0 — De-risk the target (spike)
- Build a Fabula Ultima actor in Foundry by hand; export to JSON. Study the
  real schema: `system.*`, required fields, `type`, embedded items.
- Pin the FU system id/version (`projectfu`).
- Stand up ThreeHats' relay on the tailnet + module; confirm round-trip:
  create a trivial actor via REST, search by flag, update it.
- **Output**: go/no-go on reusing ThreeHats vs. a thin custom module.

### Phase 1 — Core mapper + CLI (the hard part, in isolation) ✅ DONE
- `src/core/` mapper (system registry + FU NPC mapper), env-agnostic.
- `src/cli.mjs`: `node src/cli.mjs build note.md [--outdir dist]` emits JSON.
- `foundry/import-macro.js`: paste-once create-or-update by `vaultId` for
  manual validation before the relay exists.
- `tests/npc.test.mjs`: 7 passing golden-ish tests.
- Handles: attributes (even 6–12), affinities (vuln/res/imm/absorb), level,
  species, rank, custom HP/MP pinning, derived defenses, traits, description.
- Now TypeScript with a `SystemMapper` interface (`src/core/types.ts`), run
  via Node's native type-stripping — still zero-build. `npm run typecheck`
  is clean under strict + erasableSyntaxOnly + verbatimModuleSyntax.
- **Milestone met**: markdown NPC → valid `projectfu` actor JSON.

  Embedded NPC attacks now supported: an `attacks:` list maps to `basic`
  ("Basic Attack") items on the actor. Entries may be inline objects or
  `[[wikilinks]]` to reusable attack notes, resolved via an injected
  `NoteResolver` (plugin: metadataCache; CLI: vault scan) so core stays pure.
  Notes without `fu-type` are skipped (so folder pushes ignore attack/prose
  notes). The import macro full-replaces embedded items on re-push (parent
  update() can't sync them).

### Phase 2 — Live push transport ✅ DONE
- `src/transport/`: `RelayClient` targets the ThreeHats relay's entity API.
  Idempotent upsert via a deterministic Foundry `_id` (hash of `vaultId`) +
  `keepId`+`override` on POST /create — one call, no search, embedded items
  stay in sync. Unit-tested with a mocked fetch.
- `otf push note.md` (config via `--relay/--api-key/--client-id` or
  `OTF_RELAY_URL/OTF_API_KEY/OTF_CLIENT_ID`).
- **Relay deployed** on the tailnet server (docker compose service
  `foundry-rest-relay`, port 3010, named volume). See [[foundry-server-infra]].
- **Milestone met (verified live):** `otf push` created both example NPCs in
  the world over the tailnet; GET-by-uuid confirmed stats + embedded attacks;
  re-push reused the same Actor id (no duplicates).

### Phase 3 — Obsidian plugin (first slice done)
- `plugin/` wraps `core` + `transport`. Frontmatter via `metadataCache`; body
  via `cachedRead` + `frontmatterPosition`. Commands: "Push note to Foundry",
  "Copy Foundry JSON to clipboard"; ribbon icon; settings tab (relay URL/key,
  client id, system) with a "Test relay" button that lists connected worlds.
  Transport wraps Obsidian `requestUrl` (CORS-safe). Builds via esbuild;
  typecheck clean; bundle load-tested.
- Folder pushes: "Push all notes in current folder", folder right-click →
  "Push folder to Foundry" (skips non-`fu-type` notes, summary Notice).
- **Milestone (first slice) met:** builds to a loadable plugin exposing the
  push workflow. Remaining: verify in a live vault; status bar, inline
  (non-Notice) validation.

### Phase 4 — Items & embedded documents (standalone `basic` done)
- ✅ Standalone `basic` Items: an attack note (`fu-type: basic`) is now pushable
  on its own, not just embedded on an NPC. The mapper reuses the same
  `buildBasicItem` builder as embedded attacks and wraps it in a top-level Item
  document. The doc's `flags.obsidianToFoundry.documentClass = "Item"` routes
  the relay to the entity's `Item` collection (default `Actor`) and the import
  macro to `game.items` / `Item.create`. Verified live (GET-by-uuid).
- Remaining: more Item types (weapons with all fields, spells, skills,
  consumables); richer embedding on actors.

### Phase R — Reverse sync (Pull): read-only mirror of Foundry actors ✅ DONE

PCs, party, and stash are **edited inside Foundry** (see
[[character-sync-constraint]]). Rather than a risky merge, the decision
(2026-07-21) is a **one-directional Pull**: Foundry → Obsidian, read-only.
No merge, no conflict handling, no read-modify-write. Push stays exactly as
today (NPC authoring + `basic` items); `character`, `party`, `stash` never
push.

**Per-type policy**

| Type | Push (Obsidian→Foundry) | Pull (Foundry→Obsidian) |
|------|--------------------------|--------------------------|
| `npc` | ✅ authoring (existing) | ✅ view live state |
| `basic` item | ✅ (existing) | — |
| `character` | ❌ pull-only | ✅ |
| `party` | ❌ pull-only | ✅ |
| `stash` | ❌ pull-only | ✅ |

**Relay read API (verified live against the world):**
- `GET /search?clientId=&filter=documentType:Actor` → `results[]` of
  `{name, uuid, subType, folder, icon}`; `subType` ∈ character/npc/party/stash.
- `GET /get?clientId=&uuid=Actor.<id>` → `{ data: <full source document> }`.
  Note: `/get` returns **stored source**, so derived fields (`resources.hp.max`,
  `derived.def.value`) are absent — recompute max via the model formula
  (`attr.base×5 + level + bonus`) when rendering; show stored values otherwise.

**Design**
- **Transport**: add `RelayClient.search(filter)` and `.get(uuid)` (unwrap
  `.data`). Read-only; no new write paths.
- **Core reverse renderer** (per system, env-agnostic): `render(doc, subType)`
  → the note's managed content. Reuses the forward config vocabulary
  (attributes/species/affinities…) so pulled notes read like authored ones.
  HTML `description` → markdown.
- **Managed-region rule** (mirror of the push side's "never clobber"):
  regenerate only a fenced `<!-- otf:foundry-state --> … <!-- /otf -->` block
  and our own frontmatter keys (`fu-type`, `name`, `foundry-uuid`, a
  `foundry-synced` timestamp). User prose and user frontmatter keys outside the
  managed region are preserved on re-pull.
- **Binding**: `foundry-uuid: Actor.<id>` in frontmatter is the re-pull key
  (survives renames). No vaultId flag needed for pull.
- **CLI**: `otf pull [--type character,party,...] [--outdir <vault>/Actors]`
  — `/search`, group by `subType`, write/refresh `<outdir>/<subType>/<name>.md`.
- **Plugin**: "Pull actors from Foundry" (modal: pick type(s)/actors),
  "Refresh this note from Foundry" (re-pull active note by its `foundry-uuid`).
- **Guardrail**: pushing a `character`/`party`/`stash` note is refused with a
  clear message (today they're simply skipped — no forward mapper exists).

**Milestone met (verified live):** `otf pull` mirrored every world actor
(character/party/stash/npc) into `Actors/<type>/`; descriptions rendered md,
party members linked as `[[Name]]`, same-named actors de-duped by a uuid
suffix, and re-pull preserved user prose + frontmatter (only the managed block
+ `foundry-synced` changed). Plugin exposes the same via *Pull actors from
Foundry* / *Refresh this note from Foundry*. 8 new tests (27 total).

### Phase 5 — Second system (D&D 5e)
- Add a 5e mapper. Deeper/nested schema validates that `SystemMapper`
  generalizes. Refactor the interface only as the second impl forces.

### Phase 6 — Stretch / release
- Bidirectional + conflict handling, Bases-view push, batch/folder UX.
- Packaging: Foundry package listing, Obsidian community-plugin submission,
  docs, self-host relay setup guide.

## Appendix: Fabula Ultima NPC schema (verified against `projectfu` source)

System `projectfu`, Foundry **v14**, DataModel-based (no `template.json`).
Actor types: `character`, `npc`, `party`, `stash`. First target: **`npc`**.

**DataModels fill defaults on `Actor.create()`** — the mapper only needs to
emit fields that differ from defaults. A minimal working NPC is just `name`,
`type: "npc"`, and the handful of stats that matter. Never emit `_id`,
`_key`, `_stats`, `ownership`, `prototypeToken` — Foundry generates them.

Human-friendly frontmatter → schema:
- `dex/ins/mig/wlp: 10` → `system.attributes.<a>.base` (even, 6–12; default 8)
- `level: 20` → `system.level.value` (5–60)
- `species: beast|construct|demon|elemental|humanoid|monster|plant|undead`
  → `system.species.value`
- `rank: soldier|elite|champion|companion|custom` → `system.rank.value`
- affinity lists → `system.affinities.<element>.base`:
  `-1` vulnerable, `0` none, `1` resistant, `2` immune, `3` absorb.
  Elements: physical, air, bolt, dark, earth, fire, ice, light, poison.
- `def/mdef/init` bonuses → `system.derived.<x>.bonus`
- `traits: "..."` → `system.traits.value` (free string)
- markdown body → `system.description` (HTMLField — render md→HTML)

**HP/MP subtlety:** normally *derived* (attributes + level + rank), so you
usually set attributes/level/rank and let Foundry compute max. To pin exact
HP/MP, use `rank: custom` — then `resources.hp.bonus` / `resources.mp.bonus`
become the flat max.

**Attacks are embedded items** in `items[]` as full `weapon` docs
(`system.attributes.primary/secondary`, `accuracy`, `damage`, `type`
melee/ranged, `category`, `damageType`). A statblock is half-complete
without them, so basic embedded attacks belong in the **first useful NPC
slice**, ahead of the general Item work in Phase 4.

## Why this order
The schema mapping is the only part with real unknowns and the only part
nobody else has built. Everything else (CLI plumbing, relay client, plugin
UI) is well-trodden. Proving the mapper first — with the fastest possible
feedback loop and no Obsidian/transport scaffolding — retires the project's
main risk before investing in the surrounding machinery.
