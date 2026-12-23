import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../dist/scripts/core/loot.js", import.meta.url), "utf8")
    .replace(/^import .*;$/gm, "").replace(/^export /gm, "");

function kill({loot = true, sac = true, grouped = false, others = false, player = false,
               moved = false, denied = false, partial = false, empty = false} = {}) {
    const actions = [];
    const props = { autoloot: loot, autosac: sac, group_id: grouped, mob_level: 4 };
    let contents = empty ? [] : [{id:"ring",name:"a ring"}];
    const tapestry = {
        world: {
            getProperty: (_, key) => props[key],
            getEntitiesInRoom: () => others ? [{id:"one"},{id:"two"}] : [{id:"one"}],
            getEntityRoomId: () => moved ? "away" : "here",
            hasTag: (_, key) => key === "corpse" || (key === "player_corpse" && player),
            send() {}, removeEntity: id => actions.push("remove " + id)
        },
        inventory: {
            getContents: () => contents,
            getAllFromContainer: (id, corpse) => {
                actions.push("take " + corpse);
                const items = contents;
                if (!denied && !partial) { contents = []; }
                return { items, denied };
            }
        },
        currency: { addGold: (id, amount) => actions.push("gold " + amount) }
    };
    runInNewContext(source + '\ncleanSoloKill("one", "here", "fresh");', { tapestry });
    return actions;
}

test("loot before sacrifice, and never destroy leftovers", () => {
    assert.deepEqual(kill(), ["take fresh", "remove fresh", "gold 4"]);
    assert.deepEqual(kill({sac:false}), ["take fresh"]);
    assert.deepEqual(kill({loot:false}), []);
    assert.deepEqual(kill({loot:false, empty:true}), ["remove fresh", "gold 4"]);
    assert.deepEqual(kill({denied:true}), ["take fresh"]);
    assert.deepEqual(kill({partial:true}), ["take fresh"]);
});

test("leave shared kills, moved corpses and player corpses alone", () => {
    for (const option of ["grouped", "others", "player", "moved"]) {
        assert.deepEqual(kill({[option]:true}), []);
    }
});
