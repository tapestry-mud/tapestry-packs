import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// CAST decides two things for a spell: what it is aimed at, and whether casting it
// starts a fight. The second comes from the spell's own `hostile` word, never from a
// list of spell names.

const spells = readFileSync(new URL("../dist/scripts/abilities/spells.js", import.meta.url), "utf8")
    .replace(/^import .*;$/gm, "");

// A caster who knows every spell named in `book`, standing with a guard.
function caster(book, { fighting = false, held = {} } = {}) {
    const out = { sent: [], engaged: [], queued: [], cast: null };
    const registered = {};
    const tapestry = {
        abilities: {
            register: def => { registered[def.id] = def; },
            getProficiency: (id, spell) => book[spell] ? 75 : null,
            getLearnedAbilities: () => Object.keys(book).map(id => ({ id })),
            getDefinition: id => book[id] ? { name: id, category: "spell", ...book[id] } : null,
            queue: (who, spell, target) => out.queued.push([spell, target])
        },
        commands: { register: cmd => { if (cmd.name === "cast") { out.cast = cmd; } } },
        combat: {
            isInCombat: () => fighting,
            getCombatants: () => ["guard"],
            engage: (who, target) => { out.engaged.push(target); return "ok"; }
        },
        args: {
            resolve: (who, word, type) => {
                if (type === "held") { return held[word] ?? null; }
                return word === "guard" ? { id: "guard" } : null;
            }
        }
    };
    runInNewContext(spells, { tapestry, isWardBlocked: () => false });
    out.registered = registered;
    out.type = words => out.cast.handler({ entityId: "me", send: text => out.sent.push(text) }, { spell_and_target: words });
    return out;
}

test("a hostile spell aimed at a creature starts the fight, then is cast", () => {
    const c = caster({ curse: { hostile: true, can_target: ["npc"] } });
    c.type("curse guard");
    assert.deepEqual(c.engaged, ["guard"]);
    assert.deepEqual(c.queued, [["curse", "guard"]]);
});

test("a spell that is not hostile is cast on a creature and starts no fight", () => {
    // A world pack's own mending spell. Its name is on no list in core.
    const c = caster({ mend: { hostile: false, can_target: ["self", "player", "npc"] } });
    c.type("mend guard");
    assert.deepEqual(c.engaged, []);
    assert.deepEqual(c.queued, [["mend", "guard"]]);
});

test("a hostile spell cast mid-fight does not start a second one", () => {
    const c = caster({ curse: { hostile: true, can_target: ["npc"] } }, { fighting: true });
    c.type("curse");
    assert.deepEqual(c.engaged, []);
    assert.deepEqual(c.queued, [["curse", "guard"]]);
});

test("an item spell looks only at what the caster holds, and never at a creature", () => {
    const c = caster({ identify: { hostile: false, can_target: ["item"] } }, { held: { sword: { id: "sword" } } });
    c.type("identify sword");
    c.type("identify guard");
    c.type("identify");
    assert.deepEqual(c.queued, [["identify", "sword"]]);
    assert.deepEqual(c.engaged, []);
    assert.deepEqual(c.sent, [
        "You aren't carrying or wearing that.\r\n",
        "Cast identify on which item? It must be one you carry or wear.\r\n"]);
});

test("CAST casts spells only: a skill the caster knows is not a spell, by full name or by prefix", () => {
    const c = caster({ kick: { category: "skill", can_target: ["npc"] }, curse: { hostile: true, can_target: ["npc"] } });
    c.type("kick");
    c.type("kick guard");
    c.type("ki guard");
    assert.deepEqual(c.sent, [
        "You don't know that spell.\r\n", "You don't know that spell.\r\n", "You don't know that spell.\r\n"]);
    assert.deepEqual(c.queued, []);
    assert.deepEqual(c.engaged, []);
});

test("a spell typed by its full name is found before any prefix", () => {
    // cure_light is learned first, so a prefix search for "cure" would reach it before
    // cure. Only the exact match gets this right.
    const c = caster({ cure_light: { hostile: false, can_target: ["self"] }, cure: { hostile: false, can_target: ["self"] } });
    c.type("cure light");
    c.type("cure");
    assert.deepEqual(c.queued, [["cure_light", "me"], ["cure", "me"]]);
});

test("a passive spell works on its own and is not cast, at a target or at no one", () => {
    const c = caster({ second_cast: { name: "Second Cast", type: "passive" } });
    c.type("second cast");
    c.type("second cast guard");
    c.type("sec");
    assert.deepEqual(c.sent, [
        "Second Cast works on its own. You do not cast it.\r\n",
        "Second Cast works on its own. You do not cast it.\r\n",
        "Second Cast works on its own. You do not cast it.\r\n"]);
    assert.deepEqual(c.queued, []);
    assert.deepEqual(c.engaged, []);
});

test("core says for each of its own spells whether it is hostile", () => {
    const { registered } = caster({});
    const said = Object.fromEntries(Object.entries(registered).map(([id, def]) => [id, def.hostile]));
    assert.deepEqual(said, { fireball: true, cure_light: false, blindness: true, shield: false, poison: true });
});

test("a creature can cast, not only a player", () => {
    assert.deepEqual([...caster({}).cast.roles], ["player", "mob"]);
});
