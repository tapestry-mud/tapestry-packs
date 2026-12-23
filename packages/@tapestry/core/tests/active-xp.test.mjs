import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../dist/scripts/progression/progression.js", import.meta.url), "utf8")
    .replace(/^import .*;$/gm, "");

function rewards(tagged) {
    const events = {}, awards = [];
    const tapestry = {
        events: { on: (name, callback) => { events[name] = callback; }, publish() {} },
        progression: {
            registerTrack() {}, getLevel: () => 10, groupShare: count => 1 / count,
            calculateMobXp: (_, __, xp) => xp, grant: (id, xp) => awards.push([id, xp])
        },
        combat: { getCombatants: () => ["idle", "playing"] },
        world: {
            getEntity: id => ({type: id === "hound" ? "npc" : "player"}),
            getProperty: (_, key) => key === "xp_value" ? 90 : null,
            getEntityRoomId: () => "gate",
            hasTag: (_, key) => tagged && key === "active_xp",
            getCurrentTick: () => 1000,
            getOnlinePlayers: () => [
                {id:"idle", lastInputTick:99}, {id:"playing", lastInputTick:100},
                {id:"ally", lastInputTick:999}
            ]
        }
    };
    runInNewContext(source, {tapestry, getSameRoomGroupMembers: () => ["ally"]});
    events["combat.kill"]({sourceEntityId:"idle", targetEntityId:"hound"});
    return awards;
}

test("idle sentry killer earns nothing while active fighters and allies keep their shares", () => {
    assert.deepEqual(rewards(true), [["playing",30], ["ally",30]]);
});

test("ordinary mobs retain normal party XP", () => {
    assert.deepEqual(rewards(false), [["idle",30], ["playing",30], ["ally",30]]);
});
