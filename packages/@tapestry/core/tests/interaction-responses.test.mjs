import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function setup() {
    const commands = {}, packets = [], output = [], events = {};
    let suppressed = false;
    const actor = {
        entityId: "p", roomId: "barn", sendToRoom() {},
        send(line) {
            output.push(line);
            if (!suppressed) packets.push(["Response.Feedback", line]);
        }
    };
    const tapestry = {
        events: {on: (key, fn) => events[key] = fn, publish() {}},
        combat: {isInCombat: () => false},
        doors: {getDoor: () => null},
        commands: { register: def => commands[def.name] = def },
        gmcp: { supports: () => true, send: (_, pkg, data) => packets.push([pkg, data]) },
        respond: { suppress: () => suppressed = true },
        rest: { getRestState: () => null },
        world: {
            getEntityRoomId: () => "barn", getRoomName: () => "Barn",
            getRoomDescription: () => "", getRoomExits: () => [], getVisibleEntities: () => [],
            sendRoomDescription(id, brief = false) {
                actor.send("Barn\r\n");
                events["room.described"]({sourceEntityId:id, roomId:"barn", data:{brief}});
            },
            sendVisual: (_, line) => output.push(line),
            moveEntity: () => true, getProperty: () => false, triggerDisposition() {},
            sendToRoomExceptSleeping() {}, getEntitiesInRoom: () => [],
            getEntity: id => id === "gone" ? null : { name: "sack" },
            getEntityTags: () => []
        },
        inventory: { examineItem: () => null },
        portals: { getKeywordExits: () => [] },
        interactions: { listFor: id => {
            assert.equal(id, "p");
            return [{ command: "lift sack" }, { command: "lift sack" }];
        } },
        quests: { getState: () => ({ active: [{ questId: "grain", name: "Barley", type: "main", stageIndex: 0,
            stageCount: 1, objectives: [{description:"Lift the sack.", current:0, required:1}] }] }) },
        ui: { width: () => 80, panel: () => "| Barley |" }
    };
    for (const file of ["look", "open", "close", "read", "quests", "movement"]) {
        const source = readFileSync(new URL("../dist/scripts/commands/" + file + ".js", import.meta.url), "utf8");
        runInNewContext(source.replace(/^import .*;$/gm, ""), { tapestry });
    }
    return { commands, actor, packets, output, tapestry };
}

test("LOOK speaks only the visible actions once and never counts a room glance", () => {
    const {commands, actor, packets, output} = setup();
    assert.notEqual(commands.look.handler(actor, {}), true);
    assert.deepEqual(packets.map(([key]) => key), ["Response.Look", "Response.Hints"]);
    assert.equal(packets[1][1].message, "You could: LIFT SACK.");
    assert.match(output.join(""), /You could: LIFT SACK\./);
    const empty = setup();
    empty.tapestry.interactions.listFor = () => [];
    empty.commands.look.handler(empty.actor, {});
    assert.deepEqual(empty.packets.map(([key]) => key), ["Response.Look"]);
});

test("brief movement keeps recovery hints and LOOK restores ordinary suggestions", () => {
    const {commands, actor, packets, output, tapestry} = setup();
    tapestry.interactions.listFor = () => [
        {command:"pick apples", questId:"pies", questName:"Sharp Enough", questRole:"recovery"}
    ];
    commands.west.handler(actor, {});
    assert.deepEqual(packets.map(([key]) => key), ["Response.Feedback", "Response.Hints"]);
    assert.match(output.join(""), /Barn\r\n\r\n<highlight>\[Quest\]/);
    assert.equal(packets[1][1].message, "Quest. PICK APPLES again for Sharp Enough.");
    packets.length = output.length = 0;
    tapestry.world.getProperty = (_, key) => key === "brief";
    const actions = [...tapestry.interactions.listFor(), {command:"pet hound"}];
    tapestry.interactions.listFor = () => actions;
    commands.west.handler(actor, {});
    assert.match(output.join(""), /PICK APPLES/);
    assert.doesNotMatch(output.join(""), /PET HOUND|You could/);
    assert.deepEqual(packets.map(([key]) => key), ["Response.Feedback", "Response.Hints"]);
    assert.deepEqual([...packets[1][1].commands], ["PICK APPLES"]);
    assert.equal(packets[1][1].message, "Quest. PICK APPLES again for Sharp Enough.");
    packets.length = output.length = 0;
    commands.look.handler(actor, {});
    assert.deepEqual(packets.map(([key]) => key), ["Response.Look", "Response.Hints"]);
    assert.match(output.join(""), /You could: PET HOUND/);
});

test("brief movement with only ordinary actions emits no blank block or hint packet", () => {
    const {commands, actor, packets, output, tapestry} = setup();
    tapestry.world.getProperty = (_, key) => key === "brief";
    commands.west.handler(actor, {});
    assert.deepEqual(output, ["Barn\r\n"]);
    assert.deepEqual(packets.map(([key]) => key), ["Response.Feedback"]);
});

test("LOOK marks local quest steps, separates ordinary actions and speaks one plain hint", () => {
    for (const [questRole, expected] of [
        ["offer", "LIFT SACK to start A Father's Favor."],
        ["objective", "PICK APPLES for Sharp Enough."],
        ["recovery", "PICK APPLES again for Sharp Enough."]
    ]) {
        const {commands, actor, packets, output, tapestry} = setup();
        const offer = questRole === "offer";
        const command = offer ? "lift sack" : "pick apples";
        tapestry.interactions.listFor = () => [
            {command:"pet hound", questId:null, questName:null, questRole:null},
            {command, questRole, questId:offer ? "village:grain" : "village:pies",
                questName:offer ? "A Father's Favor" : "Sharp Enough"}
        ];
        commands.look.handler(actor, {});
        assert.deepEqual(packets.map(([key]) => key), ["Response.Look", "Response.Hints"]);
        assert.equal(output.slice(1).join("").replace(/<[^>]+>/g, ""),
            "\r\n[Quest] " + expected + "\r\nYou could: PET HOUND.\r\n");
        assert.equal(packets[1][1].message, "Quest. " + expected + " You could: PET HOUND.");
        assert.deepEqual([...packets[1][1].commands], ["PET HOUND", command.toUpperCase()]);
    }
});

test("journal speaks a summary without sending a second log or reading the frame", () => {
    for (const subcommand of [undefined, "barley", "missing"]) {
        const {commands, actor, packets} = setup();
        commands.quests.handler(actor, {subcommand});
        assert.equal(packets.length, 1);
        const [[key, data]] = packets;
        assert.equal(key, "Response.Quests");
        assert.deepEqual(Object.keys(data).sort(), ["message", "status", "view"]);
        assert.match(data.message, subcommand === "missing" ? /No active quest/ : /Lift the sack/);
    }
});

test("only successful targeted inspection and door changes count", () => {
    const {commands, actor, tapestry} = setup();
    for (const key of ["look", "examine", "open", "close", "read"]) {
        assert.equal(commands[key].reportsSuccess, true);
    }
    for (const key of ["look", "examine"]) {
        assert.notEqual(commands[key].handler(actor, {target:{id:"gone"}}), true);
        assert.equal(commands[key].handler(actor, {target:{id:"sack"}}), true);
    }
    assert.notEqual(commands.read.handler(actor, {item:{id:"sack"}}), true);
    for (const key of ["open", "close"]) {
        const args = {target:{door:{name:"gate", isClosed:key === "open"}, direction:"north"}};
        tapestry.doors = {[key]: () => false};
        assert.notEqual(commands[key].handler(actor, args), true);
        tapestry.doors[key] = () => true;
        assert.equal(commands[key].handler(actor, args), true);
    }
});
