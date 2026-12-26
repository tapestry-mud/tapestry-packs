---
release: 0.2.1
specs: [core-inventory.md, core-abilities.md, core-navigation.md, survival.md]
---

# Instant Consumable Effects Move to Core; Inspection Follow-ups

## Why

Playtesting the item inspection work on a world that loads core and nothing else found four
gaps. A healing draught healed nothing, because the code that applies `core:instant-heal`
lived in `@tapestry/survival`. Identify named a draught's effect and left out how much it
does. EXAMINE on a carried item showed its numbers and none of what its author wrote about
it. And `cast kick`, typed by someone who knows the kick skill, asked who to cast it on.

## What

**Instant effects are core's (core-inventory, survival).** `core:instant-heal` and
`core:instant-restore` are applied by `scripts/items/consumable-effects.ts` in core, on the
engine's `item.consumed` event. A world needs no other pack for a healing draught to heal.
The consumer is told what actually went in, measured from the vital before and after, so a
25 HP draught drunk 10 HP short of full says `(+10 HP)`, and one drunk at full health says
it restored nothing. `@tapestry/survival` no longer
carries the code. It is the only other place that ever applied these effects, so a world
that loads both packs heals once. `tests/consumable-effects.test.mjs` loads both compiled
packs together and asserts that.

**Identify says how much (core-inventory, core-abilities).** The identify report reads
`effectData` from the engine's `identifyItem`. An effect core applies describes itself:
`Effect: restores 25 HP`. Any other effect is named as before. Either way, each value
authored for it that the first line did not already say gets a line of its own, such as
`Effect proficiency: 10`.

**EXAMINE shows a carried item's description (core-navigation).** A carried item's authored
`description` prints under its name, before the numbers, where an item on the floor already
showed it.

**CAST casts spells only (core-abilities).** The exact-name match in `resolveSpellName` now
asks the same question the prefix match asked: is this ability a spell. `cast kick` answers
"You don't know that spell." A passive spell (second cast) is a spell and is not cast:
`cast second cast` answers "Second Cast works on its own. You do not cast it." where it
used to ask for a target, and given one, queued the passive.

## Notes

- Versions: core 0.2.1 needs engine 0.2.3 (the inspection API, the `hostile` field, and
  `effectData` on `identifyItem`). Engine 0.2.2 was tagged and never published. Engine 0.2.3
  is also what lets a draught keep its amount through a logout: before it, `effect_data` was
  dropped by every save, so a carried draught healed nothing after a reload whichever pack
  applied the effect. From 0.2.3 a saved item holds its own `effect_data`. Core 0.2.1 is a
  patch number that needs a newer engine. That is safe only because no world reaches core
  0.2.x through a range: the one world on it pins `0.2.0` exactly. Survival is 0.2.0 and depends on core `^0.2.1`. The minor
  bump matters: a world on survival `^0.1` with core `^0.1` keeps survival 0.1.6, which
  still heals. A survival 0.1.7 without the heal code would have taken healing away from it.
- The engine checks that a pack's dependency is loaded, not which version. A packs folder
  assembled by hand with survival 0.1.6 beside core 0.2.1 would heal twice. The CLI will not
  resolve that pair, because survival 0.1.6 asks for core `^0.1.4`.
- Healing from a consumable does not look at the `no_heal` tag, which the Cure Light spell
  does. That was true in survival too and is unchanged.
- Something worn or wielded still cannot be examined: the `visible` argument type does not
  search equipment. That gap is older than this work and is not closed here.
