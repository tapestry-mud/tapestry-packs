import * as tapestry from "@tapestry/engine";
import { itemDisplay } from "../core/item-display.js";
import { conditionIndex, conditionText } from "../combat/condition.js";

// Band logic lives in combat/condition.ts (B.2) - ONE ladder shared with the
// combat condition line so look and combat can never disagree.
function getHealthTierText(entityId) {
    var stats = tapestry.stats.get(entityId);
    if (!stats) { return null; }
    return conditionText(conditionIndex(stats.hp, stats.maxHp));
}

// ROM-style worn slot label, e.g. "worn on head". Multi-slots arrive keyed
// "finger:0" -- strip the index. Unknown/custom slots fall back to a generic
// phrase. Bracketed + right-aligned by the caller (mirrors the `equipment`
// command); square brackets, so nothing here trips the markup allowlist.
function wornSlotPhrase(slotKey) {
    var base = slotKey.indexOf(':') >= 0 ? slotKey.substring(0, slotKey.indexOf(':')) : slotKey;
    var phrases = {
        light: 'used as light',
        head: 'worn on head',
        neck: 'worn around neck',
        torso: 'worn on body',
        cloak: 'worn about body',
        waist: 'worn about waist',
        arms: 'worn on arms',
        hands: 'worn on hands',
        wrist: 'worn around wrist',
        finger: 'worn on finger',
        shield: 'worn as shield',
        legs: 'worn on legs',
        feet: 'worn on feet',
        held: 'held in hands',
        floating: 'floating nearby',
        wield: 'wielded'
    };
    return phrases[base] || ('worn on ' + base);
}

// Worn-equipment list: occupied slots only, in SlotRegistry order, formatted
// like the `equipment` command -- a right-aligned [label] column then the item.
// getSlots reads any entity (resolves by id), so this works for players and mobs.
function renderWornEquipment(actor, entityId, entityName) {
    var slots = tapestry.equipment.getSlots(entityId);
    if (!slots || slots.length === 0) { return; }

    var worn = [];
    var labelWidth = 0;
    for (var i = 0; i < slots.length; i++) {
        var s = slots[i];
        if (s.empty) { continue; }
        var label = '[' + wornSlotPhrase(s.slot) + ']';
        if (label.length > labelWidth) { labelWidth = label.length; }
        worn.push({ label: label, item: itemDisplay(s.itemName, s.rarityKey, s.essenceKey) });
    }
    if (worn.length === 0) { return; }

    actor.send('\r\n' + entityName + ' is using:\r\n');
    for (var j = 0; j < worn.length; j++) {
        var pad = '';
        var need = labelWidth - worn[j].label.length;
        for (var k = 0; k < need; k++) { pad += ' '; }
        actor.send(pad + worn[j].label + ' ' + worn[j].item + '\r\n');
    }
}

// Slot/weight/rarity/modifier lines shared by every examine surface that can
// resolve full item stats via `inventory.examineItem` (inventory + room
// floor items today; see look.ts's lookAtTarget for which branches call
// this). One renderer so the surfaces can never drift - Task 11b (spec 4.3
// gear legibility): a room-floor item used to show name+description only,
// with no way to compare it against gear already in hand. No banner, no
// description line, no container-contents listing - callers wrap this with
// their own name banner (and, where the surface has one, description) so
// that text stays exactly where each branch already puts it.
function renderItemStats(actor, item) {
    if (item.slotDisplay) { actor.send('  Slot: ' + item.slotDisplay + '\r\n'); }
    if (item.weight > 0) { actor.send('  Weight: ' + item.weight + '\r\n'); }
    if (item.rarity) {
        actor.send('  Rarity: <item.' + item.rarity + '>' + item.rarity + '</item.' + item.rarity + '>\r\n');
    }
    if (item.modifiers && item.modifiers.length > 0) {
        actor.send('  Modifiers:\r\n');
        item.modifiers.forEach(function(m) {
            var sign = m.value >= 0 ? '+' : '';
            actor.send('    ' + sign + m.value + ' ' + m.stat + '\r\n');
        });
    }
}

function lookAtTarget(actor, resolved) {
    if (!resolved) { return false; }

    if (resolved.source === 'inventory') {
        var item = tapestry.inventory.examineItem(actor.entityId, resolved.name);
        if (item) {
            actor.send('\r\n<highlight>--- ' + item.name + ' ---</highlight>\r\n');
            renderItemStats(actor, item);
            // A readable surface carries its content in `text`, not `description` (that is
            // what `read` prints). Without this, looking at a readable fixture renders an
            // empty box - cosmetic on a signpost, fatal on the Tapestry, which is the only
            // index of the game (S2-6). Show the text on look too; `read` still works and
            // is still what a consumable book path goes through.
            var invLookTags = tapestry.world.getEntityTags(item.id) || [];
            if (invLookTags.indexOf('readable') !== -1) {
                var invLookText = tapestry.world.getProperty(item.id, 'text');
                if (invLookText) {
                    actor.send('  ' + String(invLookText).split('\r\n').join('\r\n  ') + '\r\n');
                }
            }
            actor.send('<highlight>---' + Array(item.name.length + 3).join('-') + '---</highlight>\r\n');
            if (item.isContainer) {
                if (item.contents && item.contents.length > 0) {
                    actor.send(item.name + ' contains:\r\n');
                    item.contents.forEach(function(c) { actor.send('  ' + c.name + '\r\n'); });
                } else {
                    actor.send(item.name + ' is empty.\r\n');
                }
            }
            return true;
        }
    }

    var details = tapestry.world.getEntity(resolved.id);
    if (!details) { return false; }

    if (resolved.type === 'npc') {
        actor.send('\r\n<npc>--- ' + details.name + ' ---</npc>\r\n');
        if (details.properties && details.properties.description) {
            actor.send('  ' + details.properties.description + '\r\n');
        }
        actor.send('<npc>---' + Array(details.name.length + 3).join('-') + '---</npc>\r\n');
        var healthText = getHealthTierText(resolved.id);
        if (healthText) { actor.send('  ' + details.name + ' ' + healthText + '.\r\n'); }
        // onLook mob hook fires at the look callsite, before the worn list renders.
        var npcTemplateId = tapestry.world.getProperty(resolved.id, 'template_id');
        if (npcTemplateId) {
            tapestry.mobs.invokeHook(npcTemplateId, 'onLook',
                { entityId: resolved.id, name: details.name, roomId: actor.roomId },
                { entityId: actor.entityId, name: actor.name },
                null);
        }
        renderWornEquipment(actor, resolved.id, details.name);
        return true;
    }

    if (resolved.type === 'player') {
        var playerHealth = getHealthTierText(resolved.id);
        actor.send('\r\n<player>' + details.name + ' is here.</player>\r\n');
        if (playerHealth) { actor.send('  ' + details.name + ' ' + playerHealth + '.\r\n'); }
        renderWornEquipment(actor, resolved.id, details.name);
        return true;
    }

    // item or container in room. `getEntity` (details) is the only source for
    // the description line, but it does not expose rarity/modifiers the way
    // `inventory.examineItem` does - so re-resolve through that same accessor
    // (it already covers loose room-floor items, not just inventory/equipped)
    // and feed it through the shared renderer, same as the inventory branch.
    actor.send('\r\n<highlight>--- ' + details.name + ' ---</highlight>\r\n');
    if (details.properties && details.properties.description) {
        actor.send('  ' + details.properties.description + '\r\n');
    }
    // A readable surface carries its content in `text`, not `description` (that is
    // what `read` prints). Without this, looking at a readable fixture renders an
    // empty box - cosmetic on a signpost, fatal on the Tapestry, which is the only
    // index of the game (S2-6). Show the text on look too; `read` still works and
    // is still what a consumable book path goes through.
    var lookTags = tapestry.world.getEntityTags(resolved.id) || [];
    if (lookTags.indexOf('readable') !== -1) {
        var lookText = tapestry.world.getProperty(resolved.id, 'text');
        if (lookText) {
            actor.send('  ' + String(lookText).split('\r\n').join('\r\n  ') + '\r\n');
        }
    }
    // examineItem takes a NAME (string), not the entity id we already have in
    // resolved.id -- its C# search order is actor.Contents, then actor's
    // Equipment (worn/wielded), then room floor, so if the actor is WEARING
    // an item whose display name matches this room item's name, the
    // Equipment fallback wins the match and hands back the actor's own worn
    // item instead. Guard by id: only trust the result if it is actually the
    // item we resolved. No id-based accessor exists engine-side to avoid this
    // re-resolution outright (see task-11b-report.md investigation) -- do
    // not remove this check without adding one.
    var roomItemStats = tapestry.inventory.examineItem(actor.entityId, resolved.name);
    if (roomItemStats && roomItemStats.id === resolved.id) {
        renderItemStats(actor, roomItemStats);
    }
    actor.send('<highlight>---' + Array(details.name.length + 3).join('-') + '---</highlight>\r\n');
    if (details.type === 'container') {
        var contents = details.inventory || [];
        if (contents.length > 0) {
            actor.send(details.name + ' contains:\r\n');
            contents.forEach(function(c) { actor.send('  ' + c.name + '\r\n'); });
        } else {
            actor.send(details.name + ' is empty.\r\n');
        }
    }
    return true;
}

function showCombatStatusInRoom(actor) {
    var npcs = tapestry.world.getEntitiesInRoom(actor.roomId, "npc");
    if (!npcs || npcs.length === 0) { return; }

    var shown = {};
    for (var i = 0; i < npcs.length; i++) {
        var entity = npcs[i];
        if (tapestry.combat.isInCombat(entity.id) && !shown[entity.id]) {
            shown[entity.id] = true;
            var healthText = getHealthTierText(entity.id);
            var suffix = healthText ? ' (' + healthText + ')' : '';
            actor.send('<combat_status>' + entity.name + ' is here, fighting!' + suffix + '</combat_status>\r\n');
        }
    }
}

// Movement, recall and explicit LOOK all describe the room. A targeted LOOK
// doesn't. Brief movement keeps only quest actions in the hint block.
tapestry.events.on('room.described', event => {
    if (!event.sourceEntityId || !event.roomId) { return; }
    const id = event.sourceEntityId;
    // The engine has already resolved reach, priority, quest state and hidden puzzles.
    const visible = tapestry.interactions?.listFor(id) || [];
    const actions = event.data?.brief ? visible.filter(a => a.questId && a.questRole) : visible;
    if (!actions.length) { return; }
    const lines: string[] = [];
    const commands = new Set<string>();
    const ordinary: string[] = [];
    const speech: string[] = [];
    for (const action of actions) {
        const word = action.command.toUpperCase();
        if (commands.has(word)) { continue; }
        commands.add(word);
        if (!action.questId || !action.questRole) {
            ordinary.push(word);
            continue;
        }
        const link = action.questRole === 'offer' ? ' to start ' :
            action.questRole === 'recovery' ? ' again for ' : ' for ';
        const suffix = (action.questName ? link + action.questName : '') + '.';
        lines.push('<highlight>[Quest]</highlight> <exits>' + word + '</exits>' + suffix);
        speech.push('Quest. ' + word + suffix);
    }
    if (ordinary.length) {
        const line = 'You could: ' + ordinary.join(', ') + '.';
        lines.push('<exits>' + line + '</exits>');
        speech.push(line);
    }
    // Movement hasn't suppressed feedback. Send only this block visually
    // so its speech setting is independent of the rest of the room.
    tapestry.world.sendVisual(id, '\r\n' + lines.join('\r\n') + '\r\n');
    if (tapestry.gmcp.supports(id, 'Response')) {
        tapestry.gmcp.send(id, 'Response.Hints', {
            status: 'ok', source: 'look', commands: [...commands],
            message: speech.join(' ').replace(/<[^>]+>/g, '')
        });
    }
});

function buildRoomLookPayload(actor) {
    var roomId = tapestry.world.getEntityRoomId(actor.entityId);
    if (!roomId) { return null; }

    var roomName = tapestry.world.getRoomName(roomId) || '';
    var roomDesc = tapestry.world.getRoomDescription(roomId) || '';
    var exits = tapestry.world.getRoomExits(actor.entityId);

    var all = tapestry.world.getVisibleEntities(roomId, actor.entityId);

    var entities = [];
    var items = [];

    for (var i = 0; i < all.length; i++) {
        var e = all[i];
        if (e.type === 'npc') {
            var templateId = tapestry.world.getProperty(e.id, 'template_id');
            var questMarker = (templateId && tapestry.quests && tapestry.quests.hasQuestMarker)
                ? tapestry.quests.hasQuestMarker(actor.entityId, templateId)
                : false;
            entities.push({ name: e.name, type: 'npc', tags: e.tags || [], questMarker: questMarker });
        } else if (e.type === 'player' && e.id !== actor.entityId) {
            entities.push({ name: e.name, type: 'player', tags: e.tags || [], questMarker: false });
        } else if (e.type === 'item' || e.type.startsWith('item:') || e.type === 'container') {
            var itemTemplateId = tapestry.world.getProperty(e.id, 'template_id');
            var itemQuestMarker = (itemTemplateId && tapestry.quests && tapestry.quests.hasQuestMarker)
                ? tapestry.quests.hasQuestMarker(actor.entityId, itemTemplateId)
                : false;
            items.push({ name: e.name, quantity: 1, questMarker: itemQuestMarker });
        }
    }

    return {
        status: 'ok',
        type: 'room',
        name: roomName,
        description: roomDesc,
        exits: exits,
        entities: entities,
        items: items
    };
}

tapestry.commands.register({
    name: 'look',
    reportsSuccess: true,
    aliases: ['l'],
    roles: ['player'],
    args: {
        target: { type: 'visible', required: false }
    },
    handler: function(actor, resolved) {
        var restState = tapestry.rest.getRestState(actor.entityId);
        if (restState === 'sleeping') {
            actor.send("You can't see anything, you're asleep.\r\n");
            return;
        }

        var target = resolved.target;

        if (!target) {
            var lookPayload = buildRoomLookPayload(actor);
            if (lookPayload) {
                tapestry.gmcp.send(actor.entityId, 'Response.Look', lookPayload);
                tapestry.respond.suppress(actor.entityId);
            }

            tapestry.world.sendRoomDescription(actor.entityId);

            var lookRoomId = tapestry.world.getEntityRoomId(actor.entityId);
            if (lookRoomId) {
                var roomExits = tapestry.world.getRoomExits(actor.entityId);
                var doorParts = [];
                for (var di = 0; di < roomExits.length; di++) {
                    var doorInfo = tapestry.doors.getDoor(lookRoomId, roomExits[di]);
                    if (doorInfo) {
                        var stateStr = doorInfo.isClosed
                            ? (doorInfo.isLocked ? 'closed, locked' : 'closed')
                            : 'open';
                        doorParts.push(roomExits[di] + ' (' + doorInfo.name + ', ' + stateStr + ')');
                    }
                }
                if (doorParts.length > 0) {
                    actor.send('<exits>Doors: ' + doorParts.join(', ') + '</exits>\r\n');
                }

                var kwExits = tapestry.portals.getKeywordExits(lookRoomId);
                if (kwExits.length > 0) {
                    var seeNames = [];
                    for (var ki = 0; ki < kwExits.length; ki++) {
                        seeNames.push(kwExits[ki].name || kwExits[ki].keyword);
                    }
                    actor.send('<exits>You see: ' + seeNames.join(', ') + '</exits>\r\n');
                }
            }

            showCombatStatusInRoom(actor);
            return;
        }

        if (lookAtTarget(actor, target)) { return true; }
        actor.send("You don't see that here.\r\n");
    }
});

tapestry.commands.register({
    name: 'examine',
    reportsSuccess: true,
    aliases: ['ex', 'exa'],
    roles: ['player'],
    args: {
        target: { type: 'visible', required: true }
    },
    handler: function(actor, resolved) {
        if (lookAtTarget(actor, resolved.target)) { return true; }
        actor.send("You don't see that here.\r\n");
    }
});
