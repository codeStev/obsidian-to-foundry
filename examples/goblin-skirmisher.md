---
fu-type: npc
name: Goblin Skirmisher
level: 5
species: humanoid
rank: soldier
attributes:
  dex: 10
  ins: 8
  mig: 8
  wlp: 6
resistances: [earth]
vulnerabilities: [fire]
traits: Cowardly, pack tactics
defenses:
  def: 1
  init: 2
attacks:
  - name: Rusty Dagger
    attributes: [dex, dex]
    accuracy: 7
    damage: 8
    type: melee
    damageType: physical
  - name: Thrown Rock
    attributes: [dex, ins]
    accuracy: 6
    damage: 6
    type: ranged
    quality: "Opportunistic: +5 damage vs. a target that already acted this round."
img: icons/creatures/magical/humanoid-giant-forest-blue.webp
---
A scrawny green raider that fights dirty and flees the moment the odds turn.

Favors ambushes from the underbrush and cheap tricks over a fair fight.
