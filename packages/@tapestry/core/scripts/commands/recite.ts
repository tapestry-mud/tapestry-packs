import * as tapestry from "@tapestry/engine";
import { identifyFor } from "../items/report.js";

// Scroll effects that work on an item the reader carries or wears, by the scroll's
// `effect_id`. A scroll authored with `consume_method: recite` and
// `effect_id: identify` identifies the item it is recited at.
var itemEffects = {
    identify: function(actor, target) {
        identifyFor(actor.entityId, target.id);
    }
};

tapestry.commands.register({
    name: 'recite',
    roles: ['player'],
    args: {
        item: { type: 'inventory', required: true },
        // A word, not yet a thing: what it names depends on the scroll. Most scrolls
        // are recited at a creature, a scroll of identify at an item.
        target: { type: 'keyword', required: false }
    },
    handler: function(actor, resolved) {
        var item = resolved.item;

        var consumeMethod = tapestry.world.getProperty(item.id, 'consume_method');
        if (consumeMethod !== 'recite') {
            actor.send("You can't recite that.\r\n");
            return;
        }

        var effectId = tapestry.world.getProperty(item.id, 'effect_id');
        var itemEffect = effectId ? itemEffects[String(effectId)] : null;

        // Find the target before the scroll is spent, so a mistyped word costs nothing.
        var target = null;
        if (itemEffect) {
            if (!resolved.target) {
                actor.send("Recite " + item.name + " at which item? It must be one you carry or wear.\r\n");
                return;
            }
            target = tapestry.args.resolve(actor.entityId, String(resolved.target), 'held');
            if (!target) {
                actor.send("You aren't carrying or wearing that.\r\n");
                return;
            }
            if (target.id === item.id) {
                actor.send("A scroll cannot be recited at itself.\r\n");
                return;
            }
        } else if (resolved.target) {
            // A word that names no creature here leaves the scroll recited at no one,
            // as it always has.
            target = tapestry.args.resolve(actor.entityId, String(resolved.target), 'entity') || null;
        }

        var result = tapestry.consumables.consume(actor.entityId, item.id);
        if (result && result.success) {
            if (itemEffect) {
                actor.send('You recite ' + item.name + ' over ' + target.name + '.\r\n');
                actor.sendToRoom(actor.name + ' recites ' + item.name + ' over ' + target.name + '.\r\n');
                itemEffect(actor, target);
            } else if (target) {
                actor.send('You recite ' + item.name + ' at ' + target.name + '.\r\n');
                tapestry.world.send(target.id, actor.name + ' recites ' + item.name + ' at you.\r\n');
                actor.sendToRoom(actor.name + ' recites ' + item.name + ' at ' + target.name + '.\r\n');
            } else {
                actor.send('You recite ' + item.name + '.\r\n');
                actor.sendToRoom(actor.name + ' recites ' + item.name + '.\r\n');
            }
        } else {
            actor.send("You can't recite that.\r\n");
        }
    }
});
