import * as tapestry from "@tapestry/engine";
import { identifyFor } from "../items/report.js";
// The Identify spell. It reads one item the caster carries or wears and prints the
// identify report from ../items/report.js, the same report a scroll of identify
// prints (see ../commands/recite.ts).
//
// Core only makes the spell exist. Who learns it, and at what level, belongs to the
// world pack's classes. Which items have more to reveal is authored on the item: the
// `identify` property, a list of plain lines.
//
// can_target "item" tells CAST to look for the target among what the caster carries
// and wears, not among the creatures in the room. hostile: false says the rest: it is
// never an attack, so it needs no fight and starts none.

tapestry.abilities.register({
    id: "identify",
    name: "Identify",
    type: "active",
    category: "spell",
    hostile: false,
    resource_cost: 20,
    proficiency_gain_chance: 0.05,
    // variance 0: reading an item is not an attack that can miss. Without it a failed
    // roll prints the combat line "Your Identify fails to connect!".
    variance: 0,
    can_target: ["item"],
    handler: function(caster, target, context) {
        if (!identifyFor(caster.entityId, target.entityId)) {
            tapestry.world.send(caster.entityId, "The item slips from your attention. You must be carrying or wearing it.\r\n");
        }
    }
});
