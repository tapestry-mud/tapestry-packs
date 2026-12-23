import * as tapestry from "@tapestry/engine";
import { sacrifice } from "../core/loot.js";

tapestry.commands.register({
    name: 'sac',
    aliases: ['sacrifice'],
    roles: ['player'],
    args: {
        item: { type: 'room_item', required: true }
    },
    handler: function(actor, resolved) {
        var item = resolved.item;

        if (!tapestry.world.hasTag(item.id, 'corpse')) {
            actor.send("You can only sacrifice corpses.\r\n");
            return;
        }

        if (tapestry.world.hasTag(item.id, 'player_corpse')) {
            var contents = tapestry.inventory.getContents(item.id);
            if (contents.length > 0) {
                actor.send("You cannot sacrifice a player corpse that still has belongings in it.\r\n");
                return;
            }
        }

        const reward = sacrifice(actor.entityId, item.id);
        actor.send('You sacrifice ' + item.name + ' to the heavens.\r\n');
        actor.sendToRoom(actor.name + ' sacrifices ' + item.name + ' to the heavens.\r\n');
        if (reward) { actor.send(reward); }
    }
});
