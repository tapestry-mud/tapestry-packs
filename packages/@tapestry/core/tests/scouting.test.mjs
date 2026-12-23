import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function scout(proficiency, roll = 0) {
    const commands = {};
    let output = "", cooldown, reads = 0;
    const actor = { entityId: "scout", send: line => output += line };
    const tapestry = {
        events: { on() {}, publish: name => assert.equal(name, "peek.success") },
        commands: { register: cmd => commands[cmd.name] = cmd },
        abilities: { register() {}, getProficiency: () => proficiency },
        rest: { getRestState: () => null },
        stats: { get: () => null },
        world: {
            getEntity: () => ({ name: "Keeper" }),
            getProperty: (_, key) => key === "peek_cooldown_until" ? cooldown : null,
            setProperty: (_, key, value) => { cooldown = value; }
        },
        rarity: { formatInline: key => key ? "[" + key + "]" : "" },
        essence: { format: key => key || "" },
        equipment: { getSlots: () => [
            { slot: "finger:1", itemName: "ring", rarityKey: "artifact", essenceKey: "fire" },
            { slot: "held", itemName: "notes", rarityKey: "rare" },
            { slot: "head", empty: true }
        ] },
        stacking: { getStacks: () => {
            reads++;
            return [{ name: "secret", rarityKey: "rare", quantity: 2 }];
        } }
    };
    const scope = { tapestry, Math: { random: () => roll }, Date: { now: () => 123 } };
    for (const file of ["core/item-display", "commands/look", "abilities/peek"]) {
        const src = readFileSync(new URL("../dist/scripts/" + file + ".js", import.meta.url), "utf8");
        runInNewContext(src.replace(/^import .*;$/gm, "").replace("export function", "function"), scope);
    }
    return {
        run(name, type = "npc") {
            output = "";
            commands[name].handler(actor, { target: { id: "other", type, name: "Keeper" } });
            return output;
        },
        reads: () => reads
    };
}

test("public inspection shows marked equipment and never opens packs", () => {
    const s = scout(100);
    for (const type of ["player", "npc"]) {
        for (const cmd of ["look", "examine"]) {
            const text = s.run(cmd, type);
            assert.match(text, /\[worn on finger\] \[artifact\] ring fire/);
            assert.match(text, /\[held in hands\] \[rare\] notes/);
            assert.doesNotMatch(text, /head|secret/);
        }
    }
    assert.equal(s.reads(), 0);
});

test("Peek checks knowledge, target, proficiency and cooldown before reading contents", () => {
    for (const [prof, type, roll] of [[null, "npc", 0], [100, "player", 0], [50, "npc", 0.5]]) {
        const s = scout(prof, roll);
        assert.doesNotMatch(s.run("peek", type), /secret/);
        assert.equal(s.reads(), 0);
    }
    const s = scout(100);
    assert.match(s.run("peek"), /\[rare\] secret \(x2\)/);
    assert.match(s.run("peek"), /Wait/);
    assert.equal(s.reads(), 1);
});
