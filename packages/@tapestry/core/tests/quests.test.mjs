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

test("the list leads with the main quest and its next unfinished step", () => {
    const side = { name:"Four Toes", type:"side", stageIndex:0, stageCount:1, stageDescription:"",
        objectives:[{description:"TRACK at the ford.", current:0, required:1}] };
    const main = { name:"A Place in the First Dance", type:"main", stageIndex:0, stageCount:2, stageDescription:"",
        objectives:[
            {description:"Win the ribbon.", current:1, required:1, complete:true},
            {description:"Take an apprenticeship.", current:0, required:1}
        ] };
    let command, panel;
    runInNewContext(script, { tapestry:{
        commands:{ register:definition => { command = definition; } },
        quests:{ getState:() => ({active:[side, main]}) },
        ui:{ width:() => 80, panel:spec => { panel = spec; return ""; } }
    }});
    command.handler({entityId:"hunter",send(){}}, {});
    const first = panel.sections[0].rows.map(r => r.content || r.left);
    assert.equal(first[0].trim(), "Next: Take an apprenticeship.");
    assert.match(panel.sections[1].rows[0].left, /First Dance/);
    assert.match(panel.sections[2].rows[0].left, /Four Toes/);
});

test("with no main quest the list has no next step line", () => {
    const side = { name:"Four Toes", type:"side", stageIndex:0, stageCount:1, stageDescription:"",
        objectives:[{description:"TRACK at the ford.", current:0, required:1}] };
    let command, panel;
    runInNewContext(script, { tapestry:{
        commands:{ register:definition => { command = definition; } },
        quests:{ getState:() => ({active:[side]}) },
        ui:{ width:() => 80, panel:spec => { panel = spec; return ""; } }
    }});
    command.handler({entityId:"hunter",send(){}}, {});
    assert.equal(panel.sections.length, 1);
});

test("a chapter of the quest line leads whatever its type says", () => {
    const side = { name:"A Main Event", type:"main", chapter:false, stageIndex:0, stageCount:1, stageDescription:"",
        objectives:[{description:"Not the line.", current:0, required:1}] };
    const chapter = { name:"The Long Road", type:"story", chapter:true, stageIndex:0, stageCount:1, stageDescription:"",
        objectives:[{description:"Walk north.", current:0, required:1}] };
    let command, panel;
    runInNewContext(script, { tapestry:{
        commands:{ register:definition => { command = definition; } },
        quests:{ getState:() => ({active:[side, chapter]}) },
        ui:{ width:() => 80, panel:spec => { panel = spec; return ""; } }
    }});
    command.handler({entityId:"hunter",send(){}}, {});
    assert.equal(panel.sections[0].rows[0].content.trim(), "Next: Walk north.");
    assert.match(panel.sections[1].rows[0].left, /Long Road/);
});
