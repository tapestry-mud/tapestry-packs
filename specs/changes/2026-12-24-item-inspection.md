---
release: 0.2.1
specs: [core-navigation.md, core-inventory.md, core-abilities.md]
---

# Item Inspection: Weapon Damage, Compare, Identify

## Why

A player could not see what a weapon does. EXAMINE showed slot, weight, rarity and stat
modifiers, and nothing about damage, so the only way to tell two blades apart was to fight
with each. There was no way to set two items side by side, and no way for a world to hold
something back about an item until a player earns the knowledge.

## What

**EXAMINE shows weapon damage (core-navigation).** A weapon gains `Damage: 2d4+1 (average 6)`
and, when it authors one, `Damage type: pierce`. The numbers come from the `damage` block of
the engine's item report, which reads the dice through the getters combat uses. Everything
EXAMINE already showed, and everything it can be aimed at, is unchanged.

**COMPARE (core-inventory).** `compare <item>` sets a carried or worn item against what is
worn in the same slot. `compare <item> with <item>` sets any two carried or worn items side by
side. When two worn items share the slot (two rings) a one-question choice flow asks which.
The report names the items First and Second and gives one full sentence per line: damage,
then each stat either item changes, with which side is higher and by how much. It has no
columns, so a screen reader loses nothing. It never says which item is better.

**Identify (core-abilities, core-inventory).** One function, `identifyFor` in
`scripts/items/report.ts`, prints the identify report: the EXAMINE lines, then what EXAMINE
leaves out (hit bonus, attack speed, armor by damage type, charges, how the item is used, its
effect, and the item's authored `identify` lines), or "Nothing more is hidden in it." Two
things call it. The `identify` spell takes an item the caster carries or wears as its target,
which CAST now resolves for any spell whose `can_target` includes `"item"`. A scroll authored
with `consume_method: recite` and `effect_id: identify` does the same when recited at an item,
and is not spent if the target is missing or wrong. Core makes both exist and places neither:
who learns the spell, where scrolls turn up, and which items carry `identify` lines belong to
the world pack.

## Notes

- Needs an engine with the item inspection API (`damage` on the item report, `compareItems`,
  `wornInSlotOf`, `identifyItem`, the `held` argument type, and the death check that leaves
  items alone). That is engine 0.2.3; 0.2.2 was tagged and never published.
- The engine has no proc mechanic. A proc chance on an item is an authored `identify` line. If
  procs become a mechanic, the line and the mechanic must be kept in step by the author.
- RECITE's target argument changed from a resolved creature to a word resolved in the handler.
  Ordinary scrolls behave as before.
- CAST no longer keeps a list of spells that are safe to cast at someone. Each spell says
  `hostile: true` or `hostile: false` on its registration and CAST reads that. A world pack's
  spell that says nothing falls back to the engine's guess (hostile only with `damage_dice`
  and no effect block), so a world's debuff spell should say `hostile: true`.
- The engine no longer makes a top-level command for a spell. CAST is the way to use one,
  for creatures too (it now takes the mob role).
- `scripts/index.ts` is new: core's cross-pack entry, exporting `identifyFor` and the report
  line builders.
