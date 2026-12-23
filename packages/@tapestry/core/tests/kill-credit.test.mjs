import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// The engine's quest watcher listens for combat.kill.credit and reads playerId, victimId and
// templateId from it. This pins that contract from the pack's side.

const source = readFileSync(new URL("../dist/scripts/progression/progression.js", import.meta.url), "utf8")
    .replace(/^import .*;$/gm, "");

// "idle" struck the blow, "playing" fought beside them, "ally" is grouped in the room,
// "away" is grouped but somewhere else.
function kill({ tagged = false } = {}) {
    const events = {}, log = [];
    const tapestry = {
        events: {
            on: (name, callback) => { events[name] = callback; },
            publish: (name, data) => { log.push([name, data]); }
        },
        progression: {
            registerTrack() {}, getLevel: () => 10, groupShare: count => 1 / count,
            calculateMobXp: (_, __, xp) => xp, grant: id => log.push(["xp", id])
        },
        combat: { getCombatants: () => ["idle", "playing", "hound-pet"] },
        world: {
            getEntity: id => ({type: id.startsWith("hound") ? "npc" : "player"}),
            getProperty: (_, key) => key === "xp_value" ? 90 : key === "template_id" ? "core:hound" : null,
            getEntityRoomId: id => id === "away" ? "elsewhere" : "gate",
            hasTag: (_, key) => tagged && key === "active_xp",
            getCurrentTick: () => 1000,
            getOnlinePlayers: () => [
                {id:"idle", lastInputTick:99}, {id:"playing", lastInputTick:100},
                {id:"ally", lastInputTick:999}
            ]
        }
    };
    runInNewContext(source, {tapestry, getSameRoomGroupMembers: () => ["ally", "away"]});
    events["combat.kill"]({sourceEntityId:"idle", targetEntityId:"hound"});
    return log;
}

const credits = log => log.filter(entry => entry[0] === "combat.kill.credit").map(entry => entry[1]);
const paid = log => log.filter(entry => entry[0] === "xp").map(entry => entry[1]);

test("kill credit names the same players who share the experience", () => {
    const log = kill();
    assert.deepEqual(credits(log).map(credit => credit.playerId), ["idle", "playing", "ally"]);
    assert.deepEqual(paid(log), ["idle", "playing", "ally"]);
});

test("each credit carries what the engine reads: player, victim and the mob's template", () => {
    for (const credit of credits(kill())) {
        assert.equal(credit.victimId, "hound");
        assert.equal(credit.templateId, "core:hound");
        assert.equal(typeof credit.playerId, "string");
    }
});

test("every credit is published before any experience is paid", () => {
    const kinds = kill().map(entry => entry[0]);
    assert.ok(kinds.indexOf("xp") > kinds.lastIndexOf("combat.kill.credit"));
});

test("an idle fighter at a sentry gets no kill credit either", () => {
    assert.deepEqual(credits(kill({tagged: true})).map(credit => credit.playerId), ["playing", "ally"]);
});
