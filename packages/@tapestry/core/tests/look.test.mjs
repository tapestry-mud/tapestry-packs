import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// EXAMINE on something carried: the name, what its author wrote about it, then its
// numbers.

const look = readFileSync(new URL("../dist/scripts/commands/look.js", import.meta.url), "utf8")
    .replace(/^import .*;$/gm, "");

function examine(item, properties = {}, tags = []) {
    const sent = [];
    const commands = {};
    const tapestry = {
        events: { on: () => {} },
        commands: { register: cmd => { commands[cmd.name] = cmd; } },
        inventory: { examineItem: () => item },
        world: {
            getProperty: (id, key) => properties[key] ?? null,
            getEntityTags: () => tags
        }
    };
    runInNewContext(look, {
        tapestry,
        itemStatLines: report => report.weight > 0 ? ["Weight: " + report.weight] : [],
        itemDisplay: name => name, conditionIndex: () => 0, conditionText: () => ""
    });
    const done = commands.examine.handler({ entityId: "me", send: text => sent.push(text) },
        { target: { source: "inventory", id: item.id, name: item.name } });
    return { sent, done };
}

const draught = { id: "d1", name: "a cherry draught", weight: 1, isContainer: false };
// The closing rule is as wide as the "--- name ---" banner.
const RULE = "<highlight>" + "-".repeat(draught.name.length + 8) + "</highlight>\r\n";

test("EXAMINE on a carried item shows what its author wrote, between the name and the numbers", () => {
    const { sent, done } = examine(draught, { description: "A stoppered vial of dark red syrup." });
    assert.equal(done, true);
    assert.deepEqual(sent, [
        "\r\n<highlight>--- a cherry draught ---</highlight>\r\n",
        "  A stoppered vial of dark red syrup.\r\n",
        "  Weight: 1\r\n",
        RULE]);
});

test("a carried item with nothing written about it shows what it always showed", () => {
    const { sent } = examine(draught);
    assert.deepEqual(sent, [
        "\r\n<highlight>--- a cherry draught ---</highlight>\r\n",
        "  Weight: 1\r\n",
        RULE]);
});

test("a carried readable shows its description, then its numbers, then its text", () => {
    const { sent } = examine({ ...draught, name: "a note" },
        { description: "A folded scrap of paper.", text: "Meet me at the mill." }, ["readable"]);
    assert.deepEqual(sent.slice(1, 4), [
        "  A folded scrap of paper.\r\n", "  Weight: 1\r\n", "  Meet me at the mill.\r\n"]);
});
