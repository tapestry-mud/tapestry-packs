import * as tapestry from "@tapestry/engine";
import { showComparison } from "../commands/compare.js";
// COMPARE <item> when more than one worn item shares its slot (two rings). One
// question: which worn item to compare against. The command seeds compare_item.

var NOTHING = "__none__";

tapestry.flows.register({
    id: "compare_choose_worn",
    display_name: "comparing items",
    trigger: "compare_choose_worn",
    cancellable: true,
    steps: [
        {
            id: "choose_worn",
            type: "choice",
            prompt: function(entity) {
                return "Compare " + entity.scratch.get("compare_item_name") + " with which?";
            },
            options: function(entity) {
                var worn = tapestry.inventory.wornInSlotOf(entity.entityId, String(entity.scratch.get("compare_item")));
                // The item can leave the player's hands while the question is open. A
                // list with nothing in it could never be answered, so offer a way out.
                if (worn.length === 0) {
                    return [{ label: "Nothing. You no longer have it to compare.", value: NOTHING }];
                }
                return worn.map(function(item) {
                    return { label: item.name, value: item.id };
                });
            },
            on_select: function(entity, option) {
                entity.scratch.set("compare_other", String(option.value));
            }
        }
    ],
    // suppress_look: the comparison is the answer. Do not read the room out after it.
    on_complete: function(entity) {
        var other = entity.scratch.get("compare_other");
        if (!other || other === NOTHING) {
            entity.send("Nothing compared.\r\n");
            return { success: true, suppress_look: true };
        }
        showComparison(entity.entityId, String(entity.scratch.get("compare_item")), String(other));
        return { success: true, suppress_look: true };
    }
});
