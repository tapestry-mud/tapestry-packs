import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// The compiled modules, with their import and export words removed so they run as
// plain scripts and leave their functions on the context.
function source(path) {
    return readFileSync(new URL(path, import.meta.url), "utf8")
        .replace(/^import .*;$/gm, "")
        .replace(/^export \{[^}]*\}[^;]*;$/gm, "")
        .replace(/^export /gm, "");
}

// report.js reads how core's own consumable effects describe themselves.
const REPORT = source("../dist/scripts/items/consumable-effects.js") + "\n" + source("../dist/scripts/items/report.js");

function report() {
    const sent = [];
    const context = { tapestry: {
        world: { send: (id, text) => sent.push(text) }, inventory: {}, events: { on: () => {} },
        stats: { getDisplayName: stat => stat === "resource" ? "Mana" : stat } } };
    runInNewContext(REPORT, context);
    return { ...context, sent };
}

const sword = { name: "a sword", location: "inventory", slotDisplay: "Wield", weight: 3, rarity: "rare",
    damage: { dice: "2d6", minimum: 2, maximum: 12, average: 7, type: "slash" },
    modifiers: [{ stat: "Strength", value: 1 }] };
const knife = { name: "a knife", location: "equipped", slotDisplay: "Wield", weight: 1, rarity: "common",
    damage: { dice: "1d6", minimum: 1, maximum: 6, average: 3.5, type: null }, modifiers: null };
const hat = { name: "a hat", location: "inventory", slotDisplay: "Head", weight: 0, rarity: null, damage: null, modifiers: [] };

test("EXAMINE lines keep their order and add damage for a weapon", () => {
    const { itemStatLines } = report();
    assert.deepEqual([...itemStatLines(sword)], [
        "Slot: Wield", "Weight: 3", "Rarity: <item.rare>rare</item.rare>",
        "Damage: 2d6 (average 7)", "Damage type: slash", "Modifiers:", "  +1 Strength"]);
});

test("a weapon with no authored type shows no type line, and a half average keeps its half", () => {
    const { itemStatLines } = report();
    assert.deepEqual([...itemStatLines(knife)], [
        "Slot: Wield", "Weight: 1", "Rarity: <item.common>common</item.common>", "Damage: 1d6 (average 3.5)"]);
});

test("something that is not a weapon shows what it always showed", () => {
    const { itemStatLines } = report();
    assert.deepEqual([...itemStatLines(hat)], ["Slot: Head"]);
});

test("a comparison names both items and gives one full sentence per fact", () => {
    const { compareLines } = report();
    const lines = [...compareLines({ first: sword, second: knife, averageDifference: 3.5, stats: [
        { stat: "Strength", first: 1, second: 0, difference: 1 },
        { stat: "Luck", first: 0, second: 2, difference: -2 },
        { stat: "MaxHp", first: 5, second: 5, difference: 0 }] })];
    assert.deepEqual(lines, [
        "First: a sword, carried.",
        "Second: a knife, worn.",
        "Damage: first 2d6 (average 7) slash, second 1d6 (average 3.5). First averages 3.5 higher.",
        "Strength: first +1, second +0. First is 1 higher.",
        "Luck: first +0, second +2. Second is 2 higher.",
        "MaxHp: first +5, second +5. The same."]);
});

test("a comparison never says which item is better", () => {
    const { compareLines } = report();
    const text = [...compareLines({ first: sword, second: knife, averageDifference: 3.5, stats: [
        { stat: "Luck", first: 0, second: 2, difference: -2 }] })].join(" ").toLowerCase();
    for (const word of ["better", "worse", "upgrade", "recommend", "should"]) {
        assert.equal(text.includes(word), false, word);
    }
});

test("comparing a weapon with something else says the other has no damage", () => {
    const { compareLines } = report();
    const lines = [...compareLines({ first: hat, second: sword, averageDifference: null, stats: [] })];
    assert.equal(lines[2], "Damage: first none, second 2d6 (average 7) slash.");
});

test("equal averages and nothing to compare each get a plain sentence", () => {
    const { compareLines } = report();
    assert.equal([...compareLines({ first: sword, second: sword, averageDifference: 0, stats: [] })][2],
        "Damage: first 2d6 (average 7) slash, second 2d6 (average 7) slash. Both average the same.");
    assert.equal([...compareLines({ first: hat, second: hat, averageDifference: null, stats: [] })][2],
        "Neither has damage or stat changes to compare.");
});

const nothing = { charges: null, maxCharges: null, consumeMethod: null, effectId: null, effectDuration: null,
    hitBonus: null, attackSpeed: null, armor: [], notes: [], hasAnything: false };

test("identify adds what looking leaves out, authored lines last and as written", () => {
    const { identifyLines } = report();
    const lines = [...identifyLines({ ...sword, identified: { ...nothing, hitBonus: 2, attackSpeed: -1,
        armor: [{ type: "bash", value: 1 }], charges: 3, maxCharges: 5, consumeMethod: "zap",
        effectId: "frost_bite", effectDuration: 20, notes: ["Chill: 5 in 100 hits slow the target."] } })];
    assert.deepEqual(lines.slice(7), [
        "Hit bonus: +2", "Attack speed: -1", "Armor against bash: +1", "Charges: 3 of 5",
        "Used by: zap", "Effect: frost bite, lasting 20 ticks", "Chill: 5 in 100 hits slow the target."]);
});

test("identify says how much a healing draught restores, not the effect's id", () => {
    const { identifiedLines } = report();
    assert.deepEqual([...identifiedLines({ ...nothing, charges: 1, maxCharges: 1, consumeMethod: "quaff",
        effectId: "core:instant-heal", effectDuration: 0, effectData: [{ key: "heal_hp", value: "25" }] })],
        ["Charges: 1 of 1", "Used by: quaff", "Effect: restores 25 HP"]);
});

test("identify names the resource a restoring draught fills", () => {
    const { identifiedLines } = report();
    assert.deepEqual([...identifiedLines({ ...nothing, consumeMethod: "quaff",
        effectId: "core:instant-restore", effectData: [{ key: "heal_resource", value: "30" }] })],
        ["Used by: quaff", "Effect: restores 30 Mana"]);
});

test("identify lists the authored numbers of an effect core does not own, one per line", () => {
    const { identifiedLines } = report();
    assert.deepEqual([...identifiedLines({ ...nothing, consumeMethod: "read", effectId: "core:grant-ability",
        effectData: [{ key: "ability_id", value: "parry" }, { key: "proficiency", value: "10" }] })],
        ["Used by: read", "Effect: core:grant-ability", "Effect ability id: parry", "Effect proficiency: 10"]);
});

test("a core effect that carries more than its amount still shows the rest", () => {
    const { identifiedLines } = report();
    assert.deepEqual([...identifiedLines({ ...nothing, effectId: "core:instant-heal",
        effectData: [{ key: "heal_hp", value: "25" }, { key: "tastes_of", value: "cherries" }] })],
        ["Effect: restores 25 HP", "Effect tastes of: cherries"]);
});

test("a healing effect with no amount authored falls back to its id", () => {
    const { identifiedLines } = report();
    assert.deepEqual([...identifiedLines({ ...nothing, effectId: "core:instant-heal", effectData: [] })],
        ["Effect: core:instant-heal"]);
});

test("identify on an item with no secrets says so", () => {
    const { identifyLines } = report();
    assert.deepEqual([...identifyLines({ ...hat, identified: nothing })], ["Slot: Head", "Nothing more is hidden in it."]);
});

test("identifyFor prints one framed report, and nothing for an item that is not held", () => {
    const run = report();
    run.tapestry.inventory.identifyItem = (who, id) => id === "hat" ? { ...hat, identified: nothing } : null;
    assert.equal(run.identifyFor("me", "sword"), false);
    assert.equal(run.sent.length, 0);
    assert.equal(run.identifyFor("me", "hat"), true);
    assert.equal(run.sent[0],
        "\r\n<highlight>--- Identify: a hat ---</highlight>\r\n  Slot: Head\r\n  Nothing more is hidden in it.\r\n"
        + "<highlight>-----------------------</highlight>\r\n");
    assert.equal(/[^\x00-\x7f]/.test(run.sent[0]), false);
});

// --- COMPARE: which two items are meant ---

function compare({ worn = [], held = {}, location = "inventory" } = {}) {
    const out = { sent: [], compared: null, flow: null };
    let command;
    const tapestry = {
        world: { send: (id, text) => out.sent.push(text) },
        events: { on: () => {} },
        commands: { register: cmd => { command = cmd; } },
        args: { resolve: (id, word, type) => { assert.equal(type, "held"); return held[word] ?? null; } },
        flows: { trigger: (id, name, seed) => { out.flow = { name, seed }; } },
        inventory: {
            wornInSlotOf: () => worn,
            inspectItem: () => ({ location }),
            compareItems: (id, first, second) => {
                out.compared = [first, second];
                return { first: sword, second: knife, averageDifference: 3.5, stats: [] };
            }
        }
    };
    runInNewContext(REPORT + "\n" + source("../dist/scripts/commands/compare.js"), { tapestry });
    out.run = rest => command.handler({ entityId: "me", send: text => out.sent.push(text) },
        { item: { id: "sword", name: "a sword", keyword: "sword" }, rest });
    return out;
}

test("COMPARE <item> uses the one thing worn in its slot", () => {
    const c = compare({ worn: [{ id: "knife", name: "a knife" }] });
    assert.equal(c.run(undefined), true);
    assert.deepEqual(c.compared, ["sword", "knife"]);
});

test("COMPARE <item> with two worn in the slot asks which", () => {
    const c = compare({ worn: [{ id: "gold", name: "a gold ring" }, { id: "silver", name: "a silver ring" }] });
    c.run(undefined);
    assert.equal(c.compared, null);
    assert.equal(c.flow.name, "compare_choose_worn");
    // Spread: the seed was built inside the sandbox, so it has that realm's prototype.
    assert.deepEqual({ ...c.flow.seed }, { compare_item: "sword", compare_item_name: "a sword" });
});

test("COMPARE <item> with nothing worn there says so, and says it differently for a worn item", () => {
    const carried = compare();
    carried.run(undefined);
    assert.equal(carried.sent[0], "You are wearing nothing in its place. Try: compare sword with <another item>\r\n");
    const wielded = compare({ location: "equipped" });
    wielded.run(undefined);
    assert.equal(wielded.sent[0], "You are wearing a sword and nothing else in its place. Try: compare sword with <another item>\r\n");
});

test("COMPARE takes the second item with or without the word WITH", () => {
    for (const rest of ["with knife", "WITH knife", "knife"]) {
        const c = compare({ held: { knife: { id: "knife" } } });
        assert.equal(c.run(rest), true);
        assert.deepEqual(c.compared, ["sword", "knife"]);
    }
});

test("each COMPARE mistake gets its own answer and compares nothing", () => {
    const cases = [
        ["with", "Compare a sword with what?\r\n"],
        ["with bogus", "You aren't carrying or wearing that.\r\n"],
        ["bogus", "You aren't carrying or wearing that.\r\n"],
        ["knife dagger", "Compare two items at a time: compare <item> with <item>\r\n"],
        ["with knife dagger", "Compare two items at a time: compare <item> with <item>\r\n"],
        ["with sword", "That is the same item.\r\n"]
    ];
    for (const [rest, answer] of cases) {
        const c = compare({ held: { knife: { id: "knife" }, dagger: { id: "dagger" }, sword: { id: "sword" } } });
        c.run(rest);
        assert.equal(c.sent[0], answer, rest);
        assert.equal(c.compared, null, rest);
    }
});
