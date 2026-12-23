import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = readFileSync(new URL("../dist/scripts/commands/read.js", import.meta.url), "utf8")
    .replace(/^import .*;$/gm, "");

test("framed notices keep markup out of speech and fall back before clipping", () => {
    let command, panel, terminal, feedback;
    let width = 80;
    const text = "<tw.heading>First steps</tw.heading>\r\n\r\nType <tw.command>READ BOARD</tw.command> to get your bearings.";
    const tapestry = {
        events: { publish: (name, data) => {
            assert.equal(name, "item.read");
            assert.equal(data.itemId, "board");
        } },
        commands: { register: cmd => command = cmd },
        world: {
            getEntityTags: () => ["readable", "framed_read"],
            getProperty: (_, key) => key === "text" ? text : null,
            sendVisual: (_, output) => terminal = output
        },
        ui: { width: () => width, panel: spec => { panel = spec; return "|frame|"; } },
        gmcp: { supports: () => true, send: (_, key, data) => {
            assert.equal(key, "Response.Feedback");
            feedback = data.message;
        }}
    };
    runInNewContext(read, { tapestry });
    const show = () => command.handler({entityId:"reader", send: output => terminal = output},
        {item:{id:"board"}});
    assert.equal(command.reportsSuccess, true);
    assert.equal(show(), true);
    assert.equal(panel.sections.length, 2);
    assert.equal(panel.forEntity, "reader");
    assert.equal(terminal.trim(), "|frame|");
    assert.equal(feedback, "First steps\r\n\r\nType READ BOARD to get your bearings.");
    width = 40;
    feedback = null;
    show();
    assert.equal(terminal, text + "\r\n");
    assert.equal(feedback, null);
});
