import * as tapestry from "@tapestry/engine";
import { compareLines, sendFramed } from "../items/report.js";
// COMPARE <item>              a carried or worn item against what is worn in its slot
// COMPARE <item> WITH <item>  any two carried or worn items
//
// The numbers come from tapestry.inventory.compareItems and the lines from
// ../items/report.js. This file only works out which two items are meant.

var NOT_HELD = "You aren't carrying or wearing that.\r\n";

export function showComparison(entityId, firstId, secondId) {
    var comparison = tapestry.inventory.compareItems(entityId, firstId, secondId);
    if (!comparison) {
        tapestry.world.send(entityId, "You no longer have both of those.\r\n");
        return false;
    }
    sendFramed(entityId, 'Compare', compareLines(comparison));
    return true;
}

tapestry.commands.register({
    name: 'compare',
    aliases: ['comp'],
    reportsSuccess: true,
    roles: ['player'],
    args: {
        item: { type: 'held', required: true },
        // Everything after the first item, read here so each mistake gets its own answer.
        rest: { type: 'text', required: false }
    },
    handler: function(actor, resolved) {
        var item = resolved.item;
        var words = String(resolved.rest || '').split(' ').filter(function(w) { return w.length > 0; });

        // "compare sword knife" means the same as "compare sword with knife".
        var saidWith = words.length > 0 && words[0].toLowerCase() === 'with';
        if (saidWith) { words = words.slice(1); }

        if (saidWith && words.length === 0) {
            actor.send("Compare " + item.name + " with what?\r\n");
            return;
        }
        if (words.length > 1) {
            actor.send("Compare two items at a time: compare <item> with <item>\r\n");
            return;
        }

        if (words.length === 1) {
            var other = tapestry.args.resolve(actor.entityId, words[0], 'held');
            if (!other) {
                actor.send(NOT_HELD);
                return;
            }
            if (other.id === item.id) {
                actor.send("That is the same item.\r\n");
                return;
            }
            return showComparison(actor.entityId, item.id, other.id);
        }

        var worn = tapestry.inventory.wornInSlotOf(actor.entityId, item.id);
        if (worn.length === 0) {
            var report = tapestry.inventory.inspectItem(actor.entityId, item.id);
            var isWorn = report && report.location === 'equipped';
            actor.send((isWorn
                ? "You are wearing " + item.name + " and nothing else in its place."
                : "You are wearing nothing in its place.")
                + " Try: compare " + item.keyword + " with <another item>\r\n");
            return;
        }
        if (worn.length === 1) {
            return showComparison(actor.entityId, item.id, worn[0].id);
        }

        // Two rings, two bracelets: the player says which one.
        tapestry.flows.trigger(actor.entityId, "compare_choose_worn", {
            compare_item: item.id,
            compare_item_name: item.name
        });
        return true;
    }
});
