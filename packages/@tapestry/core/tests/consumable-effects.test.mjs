import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Core owns the two effects a consumable can carry that happen at once: healing and
// restoring the resource. A world with no other pack gets them, and a world that also
// loads Survival gets them exactly once.

function source(path) {
    return readFileSync(new URL(path, import.meta.url), "utf8")
        .replace(/^import .*;$/gm, "")
        .replace(/^export \{[^}]*\}[^;]*;$/gm, "")
        .replace(/^export /gm, "");
}

const CORE = source("../dist/scripts/items/consumable-effects.js");
// Built by `tsc` in the survival pack. The last test needs it.
const SURVIVAL = "../../survival/dist/scripts/sustenance.js";

// One drinker. `scripts` are loaded in order, the way packs load.
function world({ hp = 50, maxHp = 100, resource = 10, maxResource = 40, scripts = [CORE] } = {}) {
    const out = { sent: [], added: [], vitals: { hp, maxHp, resource, maxResource } };
    const listeners = [];
    const tapestry = {
        events: { on: (type, handler) => listeners.push({ type, handler }), publish: () => {} },
        stats: {
            get: () => ({ ...out.vitals }),
            // The engine caps a vital at its maximum. So does this.
            addVital: (id, vital, amount) => {
                out.added.push([vital, amount]);
                const cap = vital === "hp" ? "maxHp" : "maxResource";
                out.vitals[vital] = Math.min(out.vitals[cap], out.vitals[vital] + amount);
            },
            getDisplayName: stat => stat === "resource" ? "Mana" : stat
        },
        world: { send: (id, text) => out.sent.push(text), getProperty: () => 100, setProperty: () => {}, hasRole: () => false },
        schedule: { everyForEach: () => {} },
        effects: { hasEffect: () => false, apply: () => {} }
    };
    scripts.forEach(script => runInNewContext(script, { tapestry }));
    out.consume = (effectId, effectData, consumeMethod = "quaff") => {
        const evt = { data: { entityId: "me", itemId: "draught", consumeMethod, effectId, effectData, sustenanceValue: 0 } };
        listeners.filter(l => l.type === "item.consumed").forEach(l => l.handler(evt));
    };
    return out;
}

test("a healing draught heals, and says the amount it restored", () => {
    const w = world({ hp: 50 });
    w.consume("core:instant-heal", { heal_hp: 25 });
    assert.equal(w.vitals.hp, 75);
    assert.deepEqual(w.sent, ["You feel a warm surge of healing energy. (+25 HP)\r\n"]);
});

test("near full health, the amount told is what went in, not what the draught holds", () => {
    const w = world({ hp: 90 });
    w.consume("core:instant-heal", { heal_hp: 25 });
    assert.equal(w.vitals.hp, 100);
    assert.deepEqual(w.sent, ["You feel a warm surge of healing energy. (+10 HP)\r\n"]);
});

test("at full health the drinker is told it restored nothing", () => {
    const w = world({ hp: 100 });
    w.consume("core:instant-heal", { heal_hp: 25 });
    assert.deepEqual(w.sent, ["A warm surge passes through you and restores nothing. (+0 HP)\r\n"]);
});

test("at full resource the line does not say power was restored", () => {
    const w = world({ resource: 40, maxResource: 40 });
    w.consume("core:instant-restore", { heal_resource: 30 });
    assert.deepEqual(w.sent, ["A rush of power passes through you and restores nothing. (+0 Mana)\r\n"]);
});

test("a restoring draught fills the resource, names it, and says the amount it restored", () => {
    const w = world({ resource: 30, maxResource: 40 });
    w.consume("core:instant-restore", { heal_resource: 30 });
    assert.equal(w.vitals.resource, 40);
    assert.deepEqual(w.sent, ["You feel your power restored. (+10 Mana)\r\n"]);
});

test("an amount that arrives as text is still a number", () => {
    const w = world({ hp: 50 });
    w.consume("core:instant-heal", { heal_hp: "25" });
    assert.deepEqual(w.added, [["hp", 25]]);
    assert.equal(w.vitals.hp, 75);
});

test("the effect does not care how the item was consumed", () => {
    const w = world({ hp: 50 });
    w.consume("core:instant-heal", { heal_hp: 5 }, "eat");
    assert.equal(w.vitals.hp, 55);
});

test("another effect, a missing amount or a nonsense amount does nothing and says nothing", () => {
    const w = world({ hp: 50 });
    w.consume("core:grant-ability", { heal_hp: 25 });
    w.consume("core:instant-heal", null);
    w.consume("core:instant-heal", {});
    w.consume("core:instant-heal", { heal_hp: -5 });
    w.consume("core:instant-heal", { heal_hp: "lots" });
    w.consume(null, null);
    assert.deepEqual(w.added, []);
    assert.deepEqual(w.sent, []);
});

test("with Survival loaded beside Core, one draught heals once and one restores once", () => {
    const w = world({ hp: 50, resource: 0, scripts: [CORE, source(SURVIVAL)] });
    w.consume("core:instant-heal", { heal_hp: 25 });
    w.consume("core:instant-restore", { heal_resource: 15 });
    assert.deepEqual(w.added, [["hp", 25], ["resource", 15]]);
    assert.equal(w.vitals.hp, 75);
    assert.equal(w.vitals.resource, 15);
    assert.equal(w.sent.length, 2);
});
