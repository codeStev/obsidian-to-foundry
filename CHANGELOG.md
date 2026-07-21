# Changelog

All notable changes to this project are documented here. The format loosely
follows [Keep a Changelog](https://keepachangelog.com/); versions are not yet
tagged (pre-1.0).

## Unreleased

### Added
- **Fabula Ultima (`projectfu`) mappers** — human-friendly markdown frontmatter
  → real Foundry documents, emitting only non-default fields:
  - Actors: `npc` (stats, affinities, level/species/rank, HP·MP pinning,
    defenses, traits, embedded attacks via inline objects or `[[links]]`).
  - Items (18 types): `basic`, `weapon`, `customWeapon`, `armor`, `shield`,
    `accessory`, `consumable`, `treasure`, `project`, `spell`, `skill`,
    `heroic`, `miscAbility`, `class`, `classFeature`, `optionalFeature`,
    `ritual`.
  - Journals: a note → a one-page `JournalEntry`; a folder → one multi-page
    entry.
- **Reverse sync (Pull)** — read-only mirror of Foundry `character`/`party`/
  `stash`/`npc` back into notes (managed block preserves your own prose).
- **Transport** — `RelayClient` over the ThreeHats REST relay: idempotent
  upsert via a deterministic id, delete-first for embedded docs, `search`/`get`
  for pulling, and compendium push via `/execute-js` (`--pack`).
- **CLI** — `otf build` / `otf push` / `otf pull`, with `--journal`, `--pack`,
  `--vault`, and relay flags/env.
- **Obsidian plugin** — push/pull/copy commands, folder push, journal push, and
  multi-world support: one vault targeting several Foundry worlds (folder-routed
  push + "Push to world…" for cross-world/shared content).

### Notes
- Deep item sub-models (damage/resource/targeting tables, feature internals)
  are left to Foundry for now.
- Compendium push requires the REST API module's `execute-js` to be enabled.
