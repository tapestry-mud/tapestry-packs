import * as tapestry from "@tapestry/engine";
import { isWardBlocked } from "../combat/ward.js";
// packs/tapestry-core/scripts/abilities/spells.js

function findCastTarget(player, targetName) {
    var entities = tapestry.world.getEntitiesInRoom(player.roomId, "npc");
    var lowerName = targetName.toLowerCase();
    for (var i = 0; i < entities.length; i++) {
        if (entities[i].name.toLowerCase().indexOf(lowerName) !== -1) {
            return entities[i].id;
        }
    }
    return null;
}

function resolveSpellName(entityId, args) {
    // Returns { id: spellId, wordsConsumed: N } or null

    // First try exact multi-word match (longest first). Only a spell counts: a caster
    // who knows the kick skill has not learned a spell called kick, and CAST KICK must
    // say so instead of asking who to cast it on. The prefix match below asks the same.
    for (var len = args.length; len >= 1; len--) {
        var candidate = [];
        for (var i = 0; i < len; i++) {
            candidate.push(args[i].toLowerCase());
        }
        var spellId = candidate.join("_");
        var prof = tapestry.abilities.getProficiency(entityId, spellId);
        var exactDef = prof ? tapestry.abilities.getDefinition(spellId) : null;
        if (exactDef && exactDef.category === "spell") {
            return { id: spellId, wordsConsumed: len };
        }
    }

    // Then try prefix match against spell IDs and display names
    // Try consuming progressively fewer words as the prefix
    var learned = tapestry.abilities.getLearnedAbilities(entityId);
    for (var tryLen = args.length; tryLen >= 1; tryLen--) {
        var input = [];
        for (var k = 0; k < tryLen; k++) {
            input.push(args[k].toLowerCase());
        }
        var inputStr = input.join(" ");
        var inputId = input.join("_");

        for (var j = 0; j < learned.length; j++) {
            var def = tapestry.abilities.getDefinition(learned[j].id);
            if (def && def.category === "spell") {
                if (learned[j].id.indexOf(inputId) === 0 ||
                    def.name.toLowerCase().indexOf(inputStr) === 0) {
                    return { id: learned[j].id, wordsConsumed: tryLen };
                }
            }
        }
    }

    return null;
}

tapestry.abilities.register({
    id: "fireball",
    name: "Fireball",
    type: "active",
    category: "spell",
    hostile: true,
    resource_cost: 25,
    proficiency_gain_chance: 0.04,
    can_target: ["npc"],
    metadata: { damage_dice: "3d8+10", damage_type: "fire" },
    handler: function(caster, target, context) {
        // Boss immunity gate: entity.vital.changed (ward.ts) is the
        // structural safety net that catches this even without this check -
        // this pre-check just gives a clean, attacker-attributed refusal
        // instead of "Your Fireball scorches X!" printing over an HP bar
        // that silently never moved.
        if (isWardBlocked(target.entityId)) {
            tapestry.world.send(caster.entityId,
                "Your Fireball scorches a shimmering ward. Magic will not part it.\r\n");
            return;
        }

        var prof = tapestry.abilities.getProficiency(caster.entityId, "fireball");
        var baseDamage = tapestry.dice.roll("3d8+10");
        var profScale = prof / 100;
        var channelBonus = caster.stats.channeling_damage || 0;
        var totalDamage = Math.floor(baseDamage * profScale) + channelBonus;

        var protection = target.stats.channeling_protection || 0;
        totalDamage = Math.max(1, totalDamage - protection);

        tapestry.combat.applyDamage(target.entityId, totalDamage, "fire");

        var dv = tapestry.combat.formatDamageVerb(totalDamage);
        tapestry.world.send(caster.entityId,
            "Your Fireball " + dv + " " + target.name + "!\r\n");
        tapestry.world.send(target.entityId,
            caster.name + "'s Fireball " + dv + " you!\r\n");
        if (caster.roomId) {
            tapestry.world.sendToRoomExceptMany(caster.roomId, [caster.entityId, target.entityId],
                caster.name + "'s Fireball " + dv + " " + target.name + "!\r\n");
        }
    }
});

tapestry.abilities.register({
    id: "cure_light",
    name: "Cure Light",
    type: "active",
    category: "spell",
    hostile: false,
    resource_cost: 15,
    proficiency_gain_chance: 0.05,
    can_target: ["self", "player"],
    metadata: { heal_dice: "2d8+5" },
    handler: function(caster, target, context) {
        var prof = tapestry.abilities.getProficiency(caster.entityId, "cure_light");
        var baseHeal = tapestry.dice.roll("2d8+5");
        var profScale = prof / 100;
        var healAmount = Math.max(1, Math.floor(baseHeal * profScale));

        if (tapestry.world.hasTag(target.entityId, "no_heal")) {
            tapestry.world.send(caster.entityId,
                "A dark force prevents your healing from reaching " + target.name + ".\r\n");
            return;
        }

        tapestry.stats.addVital(target.entityId, "hp", healAmount);
        if (target.entityId === caster.entityId) {
            tapestry.world.send(caster.entityId,
                "Your cure light heals you for " + healAmount + " hp.\r\n");
        } else {
            tapestry.world.send(caster.entityId,
                "Your cure light heals " + target.name + " for " + healAmount + " hp.\r\n");
            tapestry.world.send(target.entityId,
                caster.name + "'s cure light heals you for " + healAmount + " hp.\r\n");
        }
    }
});

tapestry.abilities.register({
    id: "blindness",
    name: "Blindness",
    type: "active",
    category: "spell",
    hostile: true,
    resource_cost: 20,
    proficiency_gain_chance: 0.03,
    can_target: ["npc", "player"],
    metadata: {},
    effect: {
        effect_id: "blindness",
        duration: 30,
        flags: ["is_blind"],
        stat_modifiers: [{ stat: "Dexterity", value: -4 }]
    },
    handler: function(caster, target, context) {
        if (tapestry.combat.savingThrow(target.entityId, "spell")) {
            tapestry.world.send(caster.entityId,
                target.name + " resists your blindness!\r\n");
            tapestry.world.send(target.entityId,
                "You resist " + caster.name + "'s blindness!\r\n");
            return false;
        }
        tapestry.world.send(caster.entityId,
            target.name + " is struck blind!\r\n");
        tapestry.world.send(target.entityId,
            "You are struck blind by " + caster.name + "!\r\n");
    }
});

tapestry.abilities.register({
    id: "shield",
    name: "Shield",
    type: "active",
    category: "spell",
    hostile: false,
    resource_cost: 30,
    proficiency_gain_chance: 0.03,
    can_target: ["self", "player"],
    metadata: {},
    effect: {
        effect_id: "shield",
        duration: 60,
        flags: ["shield"],
        stat_modifiers: []
    },
    handler: function(caster, target, context) {
        tapestry.world.send(target.entityId,
            "A shimmering magical shield surrounds you.\r\n");
        if (target.roomId) {
            tapestry.world.sendToRoomExcept(target.roomId, target.entityId,
                "A shimmering magical shield surrounds " + target.name + ".\r\n");
        }
    }
});

tapestry.abilities.register({
    id: "poison",
    name: "Poison",
    type: "active",
    category: "spell",
    hostile: true,
    resource_cost: 20,
    proficiency_gain_chance: 0.03,
    can_target: ["npc", "player"],
    metadata: {},
    effect: {
        effect_id: "poisoned",
        duration: 40,
        flags: ["is_poisoned", "no_heal"],
        stat_modifiers: [{ stat: "Strength", value: -3 }]
    },
    handler: function(caster, target, context) {
        if (tapestry.combat.savingThrow(target.entityId, "spell")) {
            tapestry.world.send(caster.entityId,
                target.name + " resists your poison!\r\n");
            tapestry.world.send(target.entityId,
                "You resist " + caster.name + "'s poison!\r\n");
            return false;
        }
        tapestry.world.send(caster.entityId,
            target.name + " is poisoned!\r\n");
        tapestry.world.send(target.entityId,
            "You feel poison coursing through your veins!\r\n");
    }
});

// --- Cast command ---
// CAST is the only way to use a spell: the engine gives a spell no command of its own
// (skills keep theirs). Creatures cast through it too, which is why it takes the mob
// role.
tapestry.commands.register({
    name: "cast",
    aliases: ["c"],
    pace: 'battle',
    roles: ['player', 'mob'],
    args: {
        spell_and_target: { type: 'text', required: true }
    },
    handler: function(player, resolved) {
        var fullInput = resolved.spell_and_target;
        var args = fullInput.split(' ').filter(function(t) { return t.length > 0; });

        var match = resolveSpellName(player.entityId, args);
        if (!match) {
            player.send("You don't know that spell.\r\n");
            return;
        }

        var spellId = match.id;
        var remainingArgs = args.slice(match.wordsConsumed);

        var spellDef = tapestry.abilities.getDefinition(spellId);

        // A passive spell (second cast) fires by itself in a fight. There is nothing to
        // aim, so do not ask for a target or queue it.
        if (spellDef && spellDef.type === "passive") {
            player.send(spellDef.name + " works on its own. You do not cast it.\r\n");
            return;
        }

        var canTarget = (spellDef && spellDef.can_target) ? spellDef.can_target : [];
        var canSelfTarget = false;
        for (var i = 0; i < canTarget.length; i++) {
            if (canTarget[i] === "self") { canSelfTarget = true; break; }
        }

        // A spell that works on an item (identify) looks for it among what the caster
        // carries and wears, and never falls back to a creature.
        if (canTarget.indexOf("item") !== -1) {
            var itemSpellName = spellDef ? spellDef.name : spellId;
            if (remainingArgs.length === 0) {
                player.send("Cast " + itemSpellName + " on which item? It must be one you carry or wear.\r\n");
                return;
            }
            var heldItem = tapestry.args.resolve(player.entityId, remainingArgs.join(" "), 'held');
            if (!heldItem) {
                player.send("You aren't carrying or wearing that.\r\n");
                return;
            }
            tapestry.abilities.queue(player.entityId, spellId, heldItem.id);
            return;
        }

        var targetId = null;
        if (remainingArgs.length > 0) {
            var token = remainingArgs.join(" ");
            var resolvedTarget = tapestry.args.resolve(player.entityId, token, 'entity');
            if (!resolvedTarget) {
                player.send("You don't see that here.\r\n");
                return;
            }
            targetId = resolvedTarget.id;
        } else if (tapestry.combat.isInCombat(player.entityId)) {
            var canTargetEnemy = false;
            for (var j = 0; j < canTarget.length; j++) {
                if (canTarget[j] === "npc") { canTargetEnemy = true; break; }
            }
            if (canTargetEnemy) {
                var combatants = tapestry.combat.getCombatants(player.entityId);
                if (combatants.length > 0) { targetId = combatants[0]; }
            }
        }

        if (!targetId) {
            if (canSelfTarget) {
                targetId = player.entityId;
            } else {
                var name = spellDef ? spellDef.name : spellId;
                player.send("Cast " + name + " on whom?\r\n");
                return;
            }
        }

        // Whether casting this at someone else starts a fight is the spell's own word
        // (`hostile` on its registration), not a list of spell names kept here.
        var hostile = !spellDef || spellDef.hostile;
        if (hostile && targetId !== player.entityId && !tapestry.combat.isInCombat(player.entityId)) {
            var result = tapestry.combat.engage(player.entityId, targetId);
            if (result !== "ok") {
                player.send("You can't attack that.\r\n");
                return;
            }
        }

        tapestry.abilities.queue(player.entityId, spellId, targetId);
    }
});
