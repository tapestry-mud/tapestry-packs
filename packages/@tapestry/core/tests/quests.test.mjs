import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../dist/scripts/commands/quests.js", import.meta.url), "utf8")
    .replace(/^import .*;$/gm, "");

for (const subcommand of [undefined, "four"]) {
    test("quest " + (subcommand || "list") + " wraps long objectives once at the player's width", () => {
        const directions = "North twice from the lodge, then west. TRACK at the ford. GIVE CAST TO LYSA.";
        const quest = { name:"Four Toes", type:"side", stageIndex:0, stageCount:1,
            stageDescription:directions, objectives:[{description:directions, current:0, required:1}] };
        let command, panel;
        runInNewContext(script, { tapestry:{
            commands:{ register:definition => { command = definition; } },
            quests:{ getState:() => ({active:[quest]}) },
            ui:{ width:() => 40, panel:spec => { panel = spec; return ""; } }
        }});
        command.handler({entityId:"hunter",send(){}}, {subcommand});
        assert.equal(panel.forEntity, "hunter");
        const matches = panel.sections[0].rows.filter(r => r.content?.includes("LYSA"));
        assert.equal(matches.length, 1);
        assert.equal(matches[0].content.trim(), "[0/1] " + directions);
        assert.equal(matches[0].wrap, true);
    });
}
