import * as tapestry from "@tapestry/engine";
import { itemDisplay } from "../core/item-display.js";

tapestry.abilities.register({
    id: "peek", name: "Peek", type: "active", category: "skill",
    resource_cost: 0, can_target: ["npc"], metadata: {}
});

tapestry.commands.register({
    name: "peek",
    roles: ["player"],
    visibleTo: actor => tapestry.abilities.getProficiency(actor.entityId, "peek") > 0,
    args: { target: { type: "visible", required: true } },
    handler: function(actor, resolved) {
        const id = actor.entityId;
        const prof = tapestry.abilities.getProficiency(id, "peek");
        if (!(prof > 0)) {
            actor.send("You haven't learned Peek.\r\n");
            return;
        }
        const target = resolved.target;
        if (target.type !== "npc" || target.source === "inventory") {
            actor.send("You can only peek at a creature in the room.\r\n");
            return;
        }
        const now = Date.now();
        if (now < Number(tapestry.world.getProperty(id, "peek_cooldown_until") || 0)) {
            actor.send("Wait a moment before trying to peek again.\r\n");
            return;
        }
        tapestry.world.setProperty(id, "peek_cooldown_until", String(now + 4000));
        if (Math.random() * 100 >= prof) {
            actor.send("You can't get a good look at what " + target.name + " carries.\r\n");
            return;
        }
        tapestry.events.publish("peek.success", { playerId: id, targetId: target.id });
        const stacks = tapestry.stacking.getStacks(target.id);
        if (!stacks.length) {
            actor.send(target.name + " carries nothing.\r\n");
            return;
        }
        actor.send("You catch a glimpse of what " + target.name + " carries:\r\n");
        stacks.forEach(function(stack) {
            const count = stack.quantity > 1 ? " (x" + stack.quantity + ")" : "";
            actor.send("  " + itemDisplay(stack.name, stack.rarityKey, stack.essenceKey) + count + "\r\n");
        });
        if (prof < 100 && Math.random() < 0.05) {
            tapestry.abilities.setProficiency(id, "peek", prof + 1);
            actor.send("Your Peek improves to " + (prof + 1) + "%.\r\n");
        }
    }
});
