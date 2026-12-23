import * as tapestry from "@tapestry/engine";

export function sacrifice(id, corpse) {
    const level = tapestry.world.hasTag(corpse, "player_corpse") ? 0 :
        Number(tapestry.world.getProperty(corpse, "mob_level") || 0);
    destroyWithContents(corpse);
    if (!(level > 0)) { return ""; }
    tapestry.currency.addGold(id, level, "sac");
    return "The heavens reward you with " + level + " gold " + (level === 1 ? "coin" : "coins") + ".\r\n";
}

function destroyWithContents(entityId) {
    var contents = tapestry.inventory.getContents(entityId);
    for (var i = 0; i < contents.length; i++) {
        destroyWithContents(contents[i].id);
    }
    tapestry.world.removeEntity(entityId);
}

// Only the corpse just created by the NPC death handler is eligible.
// Recheck contents after GET ALL, including denied or partial transfers.
export function cleanSoloKill(id, room, corpse) {
    if (!id || !room) { return; }
    const loot = tapestry.world.getProperty(id, "autoloot") === true;
    const sac = tapestry.world.getProperty(id, "autosac") === true;
    if ((!loot && !sac) || tapestry.world.getProperty(id, "group_id")) { return; }
    const players = tapestry.world.getEntitiesInRoom(room, "player");
    if (players.length !== 1 || players[0].id !== id ||
        tapestry.world.getEntityRoomId(corpse) !== room ||
        !tapestry.world.hasTag(corpse, "corpse") || tapestry.world.hasTag(corpse, "player_corpse")) { return; }
    if (loot && tapestry.inventory.getContents(corpse).length) {
        const result = tapestry.inventory.getAllFromContainer(id, corpse);
        if (!result || result.denied) { return; }
        for (const item of result.items) {
            tapestry.world.send(id, "You get " + item.name + ".\r\n");
        }
    }
    if (sac && tapestry.world.getEntityRoomId(corpse) === room && !tapestry.inventory.getContents(corpse).length) {
        const reward = sacrifice(id, corpse);
        tapestry.world.send(id, "You sacrifice the empty corpse.\r\n" + reward);
    }
}
