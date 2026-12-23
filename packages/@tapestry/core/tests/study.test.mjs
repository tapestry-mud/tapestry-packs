import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = readFileSync(new URL("../dist/scripts/commands/read.js", import.meta.url), "utf8")
    .replace(/^import .*;$/gm, "");
function study(skills, { rare = false, wis = 25, gained = 7, owned = true, roll = 0 } = {}) {
    let command;
    let consumed = 0;
    const caps = {};
    const props = { grants_ability: "kick", field_study: true, study_gain: gained,
        grants_proficiency: 55, study_bonus_skill: rare ? "parry" : null, text: "Study." };
    const tapestry = {
        events: { publish: name => assert.equal(name, "item.read") },
        commands: { register: cmd => command = cmd },
        world: { getProperty: (_, k) => props[k], getEntityTags: () => ["readable","consumable"] },
        stats: { get: () => ({wisdom:wis}) },
        abilities: {
            getDefinition: id => ({ name: id }),
            getProficiency: (_, id) => skills[id] ?? null,
            learn: (_, id, opts) => skills[id] = opts.proficiency,
            setProficiency: (_, id, n) => skills[id] = n
        },
        consumables: { consume: () => { if (owned) consumed++; return {success: owned}; } },
        training: { setCap: (_, id, tier) => caps[id] = tier }
    };
    const math = Object.create(Math);
    math.random = () => roll;
    runInNewContext(read, {tapestry, Math: math});
    const success = command.handler({entityId:"reader", send(){}, sendToRoom(){}}, {item:{id:"notes"}});
    assert.equal(success === true, consumed === 1);
    return {skills, consumed, caps};
}
test("Wisdom changes first study and repeat gains", () => {
    assert.equal(study({}, {wis:5}).skills.kick, 56);
    assert.equal(study({}).skills.kick, 60);
    assert.equal(study({kick:60},{roll:0.99}).skills.kick, 76);
});
test("a primer cannot be farmed for repeat gains", () => {
    assert.equal(study({kick:60},{gained:0}).consumed, 0);
});
test("one annotated copy can finish Kick and teach Parry", () => {
    assert.deepEqual(study({kick:98},{rare:true}), {
        skills:{kick:100,parry:30}, caps:{kick:"master",parry:"master"}, consumed:1
    });
});
test("preserve a fully mastered edition and reject reading from the floor", () => {
    assert.equal(study({kick:100, parry:100},{rare:true}).consumed, 0);
    assert.deepEqual(study({}, {owned:false}).skills, {});
});
