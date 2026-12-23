import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function create() {
    const rooms = new Map();
    const world = {
        getOnlinePlayers: () => Array.from(rooms.keys(), id => ({id})),
        getEntityRoomId: id => rooms.get(id)
    };
    const ctx = {tapestry:{world,area:{get:()=>null}},rooms};
    const source = readFileSync(new URL("../dist/scripts/public-run.js", import.meta.url), "utf8");
    runInNewContext(source.replace(/^import .*;$/gm,"").replace(/^export /gm,""),ctx);
    return ctx;
}
const id = "oracle-run-public-1-2";
const bell = "oracle-run:" + id + "-1_0_0";
test("empty unfinished shifts survive, cleared shifts reset only after everyone exits", () => {
    const r = create();
    assert.equal(r.publicAdmission(id),"create");
    r.openPublicRun(id,"shift");
    assert.equal(r.publicAdmission(id),"forming");
    r.markPublicReady(id);
    assert.equal(r.publicAdmission(id),"join");
    r.rooms.set("friend",bell);
    assert.equal(r.finishPublicRun(id),true);
    assert.equal(r.finishPublicRun(id),false);
    assert.equal(r.publicAdmission(id),"wait");
    r.rooms.delete("friend");
    assert.equal(r.publicAdmission(id),"reset");
});
test("support credit requires the actual station and expires on reset", () => {
    const r = create();
    r.openPublicRun(id,"shift");
    r.markPublicReady(id);
    r.rooms.set("helper",bell);
    assert.equal(r.creditPublicSupport(id,"helper","hub"),false);
    assert.equal(r.creditPublicSupport(id,"helper",bell),true);
    assert.equal(r.supportedFrom(id,"helper","hub"),false);
    assert.equal(r.supportedFrom(id,"helper",bell),true);
    r.finishPublicRun(id);
    assert.equal(r.creditPublicSupport(id,"helper",bell),false);
    r.openPublicRun(id,"shift");
    assert.equal(r.supportedFrom(id,"helper",bell),false);
});
