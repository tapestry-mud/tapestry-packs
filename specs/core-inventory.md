---
capability: core-inventory
last-updated: 2026-12-25
---

# core-inventory

Item manipulation, equipping, and loot protection provided by `@tapestry/core`.

## Overview

The inventory capability covers every command that moves items between the world and
actor possession, equips or unequips gear, consumes or activates items, and controls
access to loot on player corpses. All commands live in
`packages/@tapestry/core/scripts/commands/` and loot access control lives in
`packages/@tapestry/core/scripts/containers/loot-protection.ts`.

## Behavior

### get / take

- Registered with alias `take`; available to roles `player` and `mob`.
  (packages/@tapestry/core/scripts/commands/get.ts:2-6)
- With no container argument and a literal `all` or `all.<keyword>` token, picks up
  every matching item from the room via `tapestry.inventory.getAll`.
  (packages/@tapestry/core/scripts/commands/get.ts:50-61)
- Items tagged `no_get` or `fixture` in the world entity are blocked: the actor receives
  "You can't pick that up."  (packages/@tapestry/core/scripts/commands/get.ts:68-72)
- When a carry-weight or capacity limit is exceeded, `tapestry.inventory.pickUp` returns
  falsy and the actor receives "You can't carry that."
  (packages/@tapestry/core/scripts/commands/get.ts:73-79)
- With a `from`/`in` container argument and the keyword `all`, transfers every item in
  that container via `tapestry.inventory.getAllFromContainer`; a `denied` result yields
  "You can't take items from that."  (packages/@tapestry/core/scripts/commands/get.ts:15-34)
- Single-item get from a container uses `tapestry.inventory.getFromContainer`; a `denied`
  result produces the same "You can't take items from that." message.
  (packages/@tapestry/core/scripts/commands/get.ts:36-47)

### drop

- Available to roles `player` and `mob`; item arg is typed `inventory` with `bulk: true`.
  (packages/@tapestry/core/scripts/commands/drop.ts:1-8)
- Bulk resolution (e.g. `drop all`) iterates the resolved array, calling
  `tapestry.inventory.drop` per item and echoing each name individually.
  (packages/@tapestry/core/scripts/commands/drop.ts:12-22)
- Single drop calls `tapestry.inventory.drop` with the item keyword and echoes to actor
  and room.  (packages/@tapestry/core/scripts/commands/drop.ts:25-29)

### give

- Transfers a single carried item to any entity (`player` or `npc`) present in the room.
  (packages/@tapestry/core/scripts/commands/give.ts:1-9)
- Publishes `entity.item.received` with item id, template id, giver id, and giver name
  so subscribers can react to receiving items.
  (packages/@tapestry/core/scripts/commands/give.ts:20-26)
- When the target is an NPC, invokes the `onGive` mob hook on its template, passing
  actor and item context.  (packages/@tapestry/core/scripts/commands/give.ts:28-36)

### put

- Available to roles `player` and `mob`; requires a carried item and an in-room container.
  (packages/@tapestry/core/scripts/commands/put.ts:1-10)
- Containers cannot nest: placing a container inside another container returns reason
  `is_container` and the message "You can't put containers in containers."
  (packages/@tapestry/core/scripts/commands/put.ts:50-51)
- Weight capacity is enforced: reason `too_heavy` yields "That would be too heavy for
  <container>."  (packages/@tapestry/core/scripts/commands/put.ts:61-62)
- Volume capacity is enforced: reason `full` yields "<container> is full."
  (packages/@tapestry/core/scripts/commands/put.ts:56-57)
- Bulk mode (`put all [container]`) transfers all carried items and reports per-item
  feedback; if the container fills mid-transfer `stopReason` is `full` or `too_heavy`
  and the actor is told "<container> is full."
  (packages/@tapestry/core/scripts/commands/put.ts:15-38)

### wear

- Available to role `player` only; bulk-capable (e.g. `wear all`).
  (packages/@tapestry/core/scripts/commands/wear.ts:1-8)
- Slot is read from `tapestry.inventory.getItemDetails`; items without a `slot` property
  are rejected with "You can't wear that."
  (packages/@tapestry/core/scripts/commands/wear.ts:63-66)
- `tapestry.equipment.equip` handles slot assignment; if the slot already held an item,
  `result.displaced` is set and the displaced item's name is echoed before the new item.
  (packages/@tapestry/core/scripts/commands/wear.ts:69-74)
- Bulk wear pre-computes which slots are already full (by comparing occupied vs total
  slot instances) and silently skips items whose slot base is exhausted; reports "Nothing
  you're carrying can be worn." if nothing succeeded.
  (packages/@tapestry/core/scripts/commands/wear.ts:17-59)
- Slot keys that include a colon (e.g. `finger:1`) are reduced to their base name for
  fullness tracking so multi-slot types are handled correctly.
  (packages/@tapestry/core/scripts/commands/wear.ts:24)

### wield

- Available to role `player` only; calls `tapestry.equipment.equip` with the hard-coded
  slot name `'wield'`.  (packages/@tapestry/core/scripts/commands/wield.ts:11)
- Displaced weapon is announced before the new one when a weapon is already wielded.
  (packages/@tapestry/core/scripts/commands/wield.ts:13-14)
- No `bulk` support; takes exactly one item argument.
  (packages/@tapestry/core/scripts/commands/wield.ts:7)

### remove

- Available to role `player` only; accepts a keyword or `all`.
  (packages/@tapestry/core/scripts/commands/remove.ts:1-8)
- `remove all` calls `tapestry.equipment.unequipAll` and echoes each removed item name;
  "You aren't wearing anything." if nothing was equipped.
  (packages/@tapestry/core/scripts/commands/remove.ts:12-23)
- For a named keyword, tries `tapestry.equipment.unequipByKeyword` first (matches item
  name), then falls back to `tapestry.equipment.unequip` (matches slot name directly).
  (packages/@tapestry/core/scripts/commands/remove.ts:25-37)

### fill

- Available to role `player` only; requires a carried item and a room-side source object.
  (packages/@tapestry/core/scripts/commands/fill.ts:1-10)
- Three failure reasons are surfaced: `not_fillable` ("You can't fill that."),
  `mixed_liquids` ("You can't mix liquids."), and `source_empty` ("<source> has dried up.").
  (packages/@tapestry/core/scripts/commands/fill.ts:23-31)

### quaff

- Available to role `player` only; validates the item's `consume_method` property equals
  `'quaff'` before delegating to `tapestry.consumables.consume`.
  (packages/@tapestry/core/scripts/commands/quaff.ts:12-14)
- Non-potion items (wrong `consume_method`) are rejected with "You can't quaff that."
  (packages/@tapestry/core/scripts/commands/quaff.ts:13-14)

### instant consumable effects

- Core applies the two consumable effects that happen at once, on the engine's
  `item.consumed` event: `core:instant-heal` adds `effect_data.heal_hp` to HP, and
  `core:instant-restore` adds `effect_data.heal_resource` to the resource. Neither looks at
  how the item was consumed. A world needs no other pack for a healing draught to heal.
  (packages/@tapestry/core/scripts/items/consumable-effects.ts:19-34; packages/@tapestry/core/scripts/items/consumable-effects.ts:64-81)
- The consumer is told what actually went in, measured from the vital before and after the
  change: a 25 HP draught drunk 10 HP short of full says `(+10 HP)`. When nothing went in,
  each effect has a sentence of its own that says so ("A warm surge passes through you and
  restores nothing.") and the line shows `(+0 HP)`. The resource is named by
  `tapestry.stats.getDisplayName('resource')`. The amount goes through `Number()` because
  values read off an event arrive CLR-wrapped. A missing, zero, negative or non-numeric
  amount does nothing and says nothing.
  (packages/@tapestry/core/scripts/items/consumable-effects.ts:36-46; packages/@tapestry/core/scripts/items/consumable-effects.ts:64-81)
- This is the only place the two effects are applied. `@tapestry/survival` applied them
  before its 0.2.0 and no longer carries the code, so a world that loads both packs heals
  once. `tests/consumable-effects.test.mjs` loads both compiled packs into one context and
  asserts one draught changes the vital once.
  (packages/@tapestry/core/scripts/items/consumable-effects.ts:1-13)
- `describeInstantEffect` gives the identify report its words for these two effects, and
  the `effect_data` key it read them from: `Effect: restores 25 HP`. For any other effect
  the report names the `effect_id` as before. Either way, each `effect_data` entry the
  first line did not already say gets a line of its own (`Effect proficiency: 10`), so
  nothing the engine reports is left out. The engine reports plain values only: a number,
  a word, true or false.
  (packages/@tapestry/core/scripts/items/consumable-effects.ts:48-62; packages/@tapestry/core/scripts/items/report.ts:124-140)

### recite

- Registered under category `social`; available to role `player`.
  (packages/@tapestry/core/scripts/commands/recite.ts:3-5)
- Validates `consume_method === 'recite'` before consuming; optionally accepts a target
  and adjusts echo accordingly. The target arrives as a word and is resolved in the handler,
  before the scroll is spent: as a creature in the room for an ordinary scroll (a word that
  names no creature leaves the scroll recited at no one, as before), or as an item the reader
  carries or wears (`held`) for a scroll whose `effect_id` names an item effect.
  (packages/@tapestry/core/scripts/commands/recite.ts:13-74)
- Item effects are a small table keyed by `effect_id`. The one entry is `identify`: after the
  scroll is consumed it prints the identify report for the target item through `identifyFor`
  in `scripts/items/report.ts`, the same function the Identify spell calls. A scroll of
  identify with no item named, an item not held, or itself as the target is refused and not
  consumed.
  (packages/@tapestry/core/scripts/commands/recite.ts:4-11; packages/@tapestry/core/scripts/items/report.ts:169-174)

### compare

- `compare <item>` (alias `comp`) compares something carried or worn against what is worn in
  the same slot; `compare <item> with <item>` (the word `with` may be left out) compares any
  two carried or worn items. The first argument is the engine's `held` type. The rest is read
  as text in the handler so each mistake gets its own answer: `with` and nothing after it, a
  second word that names nothing held, three items, the same item twice.
  (packages/@tapestry/core/scripts/commands/compare.ts:21-59)
- With one item and nothing else worn in its slot, the command says so and suggests the
  two-item form. With exactly one worn there, it compares against it. With more than one
  (two rings) it triggers the one-step choice flow `compare_choose_worn`, whose options are
  the worn items in that slot. The flow does not read the room out after the answer, and
  offers a single way out if the item left the player's hands while the question was open.
  (packages/@tapestry/core/scripts/commands/compare.ts:61-80; packages/@tapestry/core/scripts/flows/compare.ts:8-46)
- The report is `compareLines` over `tapestry.inventory.compareItems`: the two items named as
  First and Second with where each is, one damage line, and one line per stat either item
  changes. Every line is a full sentence that starts with its label, with no columns, so it
  reads the same on a screen reader. It states which side each number favours and never which
  item is better.
  (packages/@tapestry/core/scripts/items/report.ts:68-97)
- Covered by `tests/item-report.test.mjs` (report lines and COMPARE's argument handling) and
  `tests/cast.test.mjs`, run with `node --test` against the compiled `dist/`.

### read

- Item must carry the tag `readable`; absence yields "There's nothing written on that."
  (packages/@tapestry/core/scripts/commands/read.ts:12-15)
- Reads the `text` property from the world entity and sends it directly to the actor.
  (packages/@tapestry/core/scripts/commands/read.ts:18-22)
- If the item is also tagged `consumable` with `consume_method === 'read'`, each read
  consumes one charge via `tapestry.consumables.consume`; multi-charge items print "The
  book creaks softly as a few pages loosen and drift free." while the last charge prints
  "The book falls apart in your hands..."  (packages/@tapestry/core/scripts/commands/read.ts:25-37)
- Uses arg type `findable`, meaning the item can be in inventory or the room (not
  inventory-only).  (packages/@tapestry/core/scripts/commands/read.ts:8)

### sac / sacrifice

- Registered with alias `sacrifice`; targets a room item (not a carried item).
  (packages/@tapestry/core/scripts/commands/sac.ts:2-3; packages/@tapestry/core/scripts/commands/sac.ts:8)
- Only entities tagged `corpse` may be sacrificed; non-corpses are rejected with "You
  can only sacrifice corpses."  (packages/@tapestry/core/scripts/commands/sac.ts:13-15)
- Player corpses (`player_corpse` tag) may not be sacrificed while they still contain
  items; the actor is told "You cannot sacrifice a player corpse that still has
  belongings in it."  (packages/@tapestry/core/scripts/commands/sac.ts:18-23)
- Non-player corpses with `mob_level > 0` reward the actor with gold equal to `mob_level`
  via `tapestry.currency.addGold` with reason string `"sac"`.
  (packages/@tapestry/core/scripts/commands/sac.ts:38-42)
- Sacrifice recursively destroys the corpse and all its contents via `destroyWithContents`.
  (packages/@tapestry/core/scripts/commands/sac.ts:46-52)
- Player corpses yield no gold regardless of level.
  (packages/@tapestry/core/scripts/commands/sac.ts:38)

### inventory / i

- Alias `i`; available to role `player` only; category `info`.
  (packages/@tapestry/core/scripts/commands/inventory.ts:2-7)
- Groups items into stacks via `tapestry.stacking.getStacks` before display.
  (packages/@tapestry/core/scripts/commands/inventory.ts:10)
- Each stack line prepends a rarity inline tag (from `tapestry.rarity.formatInline`) and
  an essence glyph (from `tapestry.essence.format`) if applicable, then appends `(xN)`
  for quantities greater than one.
  (packages/@tapestry/core/scripts/commands/inventory.ts:17-22)
- Panel header shows "Inventory" on the left and total item count (sum of stack
  quantities) on the right.  (packages/@tapestry/core/scripts/commands/inventory.ts:36-38)
- Gold balance is shown below the item list via `tapestry.currency.getGold`.
  (packages/@tapestry/core/scripts/commands/inventory.ts:28-29)

### equipment / eq

- Alias `eq`; available to role `player` only; category `info`.
  (packages/@tapestry/core/scripts/commands/equipment.ts:2-6)
- Slot list comes from `tapestry.equipment.getSlots`; empty slots display with subtle
  styling using `tapestry.equipment.getEmptyText()`.
  (packages/@tapestry/core/scripts/commands/equipment.ts:9-10; packages/@tapestry/core/scripts/commands/equipment.ts:23-24)
- Filled slots prepend rarity tag and essence glyph to the item name, matching the
  format used in the inventory command.
  (packages/@tapestry/core/scripts/commands/equipment.ts:26-30)
- Slot label column width is computed dynamically to right-align all slot names to the
  longest label in the current slot list.
  (packages/@tapestry/core/scripts/commands/equipment.ts:16-19)

### loot-protection

- Fires on the `container.access.check` event; enforces policy only on entities tagged
  `player_corpse`.  (packages/@tapestry/core/scripts/containers/loot-protection.ts:9-17)
- Current hard-coded policy is `owner_only`: only the entity whose id matches
  `container.properties.owner` may access the corpse.
  (packages/@tapestry/core/scripts/containers/loot-protection.ts:23-38)
- Three policy values are defined in comments: `owner_only`, `permission`, and `none`
  (open PvP loot); the `tapestry.config` module needed to make this runtime-configurable
  does not yet exist.  (packages/@tapestry/core/scripts/containers/loot-protection.ts:1-7)
- Blocked access calls `event.cancel()` and sends "That corpse doesn't belong to you."
  to the accessor.  (packages/@tapestry/core/scripts/containers/loot-protection.ts:34-38)
- Non-player-corpse containers (regular chests, bags, NPC corpses) are exempt from the
  policy check entirely.  (packages/@tapestry/core/scripts/containers/loot-protection.ts:15-17)

## Rejected and Reverted

- None on record.

## Change Log

- 2026-12-25 [instant-effects-in-core](changes/2026-12-25-instant-effects-in-core.md) - core applies core:instant-heal and core:instant-restore and reports the amount actually restored; identify reports how much a consumable's effect does
- 2026-12-24 [item-inspection](changes/2026-12-24-item-inspection.md) - COMPARE command and choice flow; RECITE resolves its target in the handler and runs the identify item effect
- 2026-07-03 [vocabulary-consolidation](changes/2026-07-03-vocabulary-consolidation.md) - fill sources carry liquid on fill_type; fill_source property removed (tag stays); drink retired for drinkable; redundant no_get dropped where fixture implies it
- None on record.
