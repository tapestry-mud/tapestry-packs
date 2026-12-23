// population.ts - v3 spawn-lazy population: geometry is minted eagerly at
// creation (geometry-mint.ts); SPAWNS happen on first player arrival per room.
//
// The stub resolver WAS the first-arrival hook; with stubs deleted the hook
// moves to the player.direction.moved subscriber (the room-revisit.ts pattern:
// core movement publishes it AFTER the room render). Because the event is
// post-render, first-visit mobs would appear silently - so population sends a
// short "stirs" line to the mover for each spawn, which reads as the room
// noticing you.
//
// First-visit tracking: an in-memory per-area set of visited pathKeys,
// persisted as the frozen "visited" ORACLE TABLE (one writeOracleTable per
// first visit, entries kept sorted). Rooms belong to the runtime-created
// destination pack, which has no loaded manifest on reboot and therefore
// validates STRICT - a pack-declared room property on generated rooms fails
// the boot (and the docker deployment cannot even write the pack scaffold).
// Oracle table side-cars ride AuthoredOracleLoader instead: no entity
// properties, no validator surface, reload-safe everywhere. After a reboot
// the set rehydrates lazily from the frozen table - the ensureAreaContext
// way. spawnMob mobs are transient (lost on reboot, never repopped by the
// engine), so a marker-persisted room stays as the player left it - the same
// outcome shipped 0.3.x had for materialized rooms.
//
// WHAT spawns is unchanged from 0.3.x (campaign stage A moves only WHERE) for
// trash/elite: same rng stream keys (coordKey ":spawn"), same mint-vs-reuse set,
// same loot draw, same level-1 flat band. Spawn density reads the PURE geometry
// band (pressure no longer biases the band). The boss clock pity timer is GONE
// (spec 5.2): the boss has an address now (lair.ts's furthest landmark), sealed
// behind the run's other minibosses (seal.ts) - nothing path-dependent left.
//
// ASCII; braces on all control flow.

import * as tapestry from "@tapestry/engine";
import { publicTemplate } from "./public-run.js";
import { hashCoord } from "./prng.js";
import {
    rngFor, mintMobInstance, mintBossInstance, mintItemInstance, mintMobInstanceByTypeId,
    mintEliteInstance, mintMinibossInstance, shouldReuse,
} from "./resolver.js";
import { rollItemDrop, dropChanceFor } from "./item-tiers.js";
import { getAreaState, getRoomArea, getRoomPath } from "./area-state.js";
import { ensureAreaContext, getMintedSet } from "./area-context.js";
import { getRunState } from "./run-state.js";
import { pureDegree, DEFAULT_SPAN, placeLandmarks, landmarkPath } from "./structure.js";
import { diceSpan, resolveBands } from "./six-axis.js";
import { pathKey } from "./coords.js";
import {
    CONTEXT_BUMP, DISPOSITION_TEMPLATES, TIER_TEMPLATES,
    rollDisposition, isEntryAdjacent, stirLine, ambientDensity, entrySafeDensity,
} from "./tiers.js";
import { spawnLevel } from "./spawn-level.js";
import { furthestLandmarkIndex } from "./lair.js";
import { mobTierLevels } from "./level-resolution.js";
import { sealBoss, sealBroken, noteMinibossSlain, initSeal, resetSeal, objectiveLine } from "./seal.js";

// Re-exported so population.ts remains the documented home of the spawn-level
// seam (Produces: AreaState.runLevel, read here); the implementation itself
// lives in spawn-level.ts, which has no engine-touching imports and is
// golden-testable under plain node (population.ts registers engine hooks at
// import time and cannot be loaded outside the Jint sandbox).
export { spawnLevel } from "./spawn-level.js";

// ---------------------------------------------------------------------------
// Tuning constants (unchanged in kind from 0.3.x room-gen.ts)
// ---------------------------------------------------------------------------

// Per-band ambient density moved to tiers.DENSITY (B.2) so the entry-zero
// structural guarantee (tiers.ambientDensity) is golden-testable beside it.

// ---------------------------------------------------------------------------
// First-visit tracking (keyed by room pathKey; persisted as the "visited"
// oracle table, hydrated once per area per session)
// ---------------------------------------------------------------------------

const _populated = new Map<string, Set<string>>();

function visitedSet(areaId: string): Set<string> {
    let s = _populated.get(areaId);
    if (!s) {
        s = new Set<string>();
        // Reload path: hydrate from the frozen visited table (restored at boot
        // by AuthoredOracleLoader). A fresh area simply has no table yet.
        try {
            const t = (tapestry as any).oracle.table(areaId + ":visited");
            if (t && t.entries) {
                for (let i = 0; i < t.entries.length; i++) {
                    const id = String((t.entries[i] && t.entries[i].id) || "");
                    if (id !== "") { s.add(id); }
                }
            }
        } catch (_err) {
            // graceful: an unreadable table never blocks population.
        }
        _populated.set(areaId, s);
    }
    return s;
}

/** Teardown: drop the visited-room set for a discarded area. The frozen "visited"
 *  oracle table goes with the area directory, so nothing needs rewriting. */
export function removeVisited(areaId: string): void {
    _populated.delete(areaId);
}

function visitKey(roomId: string): string | null {
    const path = getRoomPath(roomId);
    if (!path) { return null; }
    return pathKey(path);
}

export function isPopulated(areaId: string, roomId: string): boolean {
    const key = visitKey(roomId);
    if (!key) { return false; }
    return visitedSet(areaId).has(key);
}

export function markPopulated(areaId: string, roomId: string): void {
    const key = visitKey(roomId);
    if (!key) { return; }
    const s = visitedSet(areaId);
    if (s.has(key)) { return; }
    s.add(key);
    // Persist: rewrite the visited table with SORTED entries so the side-car
    // bytes depend only on the set, not the visit order.
    try {
        const keys: string[] = [];
        s.forEach(function (k: string): void { keys.push(k); });
        keys.sort();
        const entries: Array<{ w: number; id: string; name: string; desc: string }> = [];
        for (let i = 0; i < keys.length; i++) {
            entries.push({ w: 1, id: keys[i], name: "visited", desc: "" });
        }
        (tapestry as any).authoring.writeOracleTable({ areaId, kind: "visited", entries });
    } catch (_err) {
        // graceful: the in-memory set still guards this session.
    }
}

// ---------------------------------------------------------------------------
// populateRoom - the stage-B threat-tier ladder for one room's first visit.
// Returns the arrival LINES (per-disposition dressing; the caller capitalizes
// and sends). Order, with every rng draw in fixed code position so per-room
// streams stay traversal-independent:
//   1. landmark - the landmark FURTHEST from entry is the boss lair (spec 5.2):
//      it spawns the sealed boss (req_seal, immune until the run's other
//      minibosses are dead - seal.ts). Every OTHER landmark keeps its frozen
//      miniboss identity (exactly one per landmark, skipped when the landmark
//      is entry-adjacent: the structurally-safe start wins over exactly-K).
//   2. elite - charged-band rooms convert their first density slot into a
//      swell-capable epithet-named elite (never at entry/entry-adjacent).
//   3. trash - the 0.3.x ambient loop (same stream keys, mint-vs-reuse, loot
//      draw), now with a dice-owned band-weighted DISPOSITION per spawn that
//      picks the template (aggro/neutral/timid).
// The boss clock pity timer is GONE (spec 5.2) - the boss has an address now.
// ---------------------------------------------------------------------------

export function populateRoom(roomId: string, areaId: string): string[] {
    const lines: string[] = [];
    const areaState = getAreaState(areaId);
    if (!areaState) { return lines; }
    const path = getRoomPath(roomId);
    if (!path) { return lines; }
    const runState = getRunState(areaState.runStateKey);
    if (!runState) { return lines; }

    const level = spawnLevel(areaState);
    const areaSeed = areaState.areaSeed;
    const roomSeed = hashCoord(areaSeed, path);
    const coordKey = String(roomSeed);
    const mintedMobTypes = getMintedSet(areaId);
    const mob1 = areaState.sixAxis["MOB-1"];
    const item1 = areaState.sixAxis["ITEM-1"];
    const item6 = areaState.sixAxis["ITEM-6"];

    // Spawn density + band from the PURE geometry degree - the same number the
    // mint used, so structure, prose cadence, and density agree.
    const room1 = areaState.sixAxis["ROOM-1"];
    let band = "chamber";
    let density = 1;
    if (room1) {
        const span = diceSpan(room1.dice);
        const degree = pureDegree(areaSeed, path, span);
        band = resolveBands(room1, degree).band;
        density = ambientDensity(band, path);
    } else {
        const degree = pureDegree(areaSeed, path, DEFAULT_SPAN);
        const raw = degree <= 2 ? 0 : (degree <= 7 ? 1 : 2);
        band = raw === 0 ? "transit" : (raw === 2 ? "charged" : "chamber");
        density = entrySafeDensity(path, raw);
    }

    const safeStart = path === "0,0,0" || isEntryAdjacent(path);

    // 1. Landmarks. placeLandmarks is pure f(seed) - cheap to recompute; no
    // landmark list is persisted in state. The landmark FURTHEST from entry is the
    // boss lair (spec 5.2): the road to it already exists (roadEdges forces a
    // Bresenham line to every landmark), its room already draws landmark-band prose
    // because its degree band is the hub band, and it is the longest walk from
    // entry, so it reads as the end without being a corridor. The remaining K-1
    // keep their minibosses, and those minibosses are what the lair's seal counts.
    let isLandmarkRoom = false;
    const landmarkCells = placeLandmarks(areaSeed, areaState.targetRooms);
    const lairIndex = furthestLandmarkIndex(landmarkCells);
    const tierLevels = mobTierLevels(level);
    let landmarkIndex = -1;
    for (let i = 0; i < landmarkCells.length; i++) {
        if (landmarkPath(landmarkCells[i]) === path) {
            landmarkIndex = i;
            isLandmarkRoom = true;
            break;
        }
    }

    if (landmarkIndex >= 0 && landmarkIndex === lairIndex && !safeStart) {
        // The lair. One boss, sealed until every miniboss is dead.
        //
        // NO LOOT IS PRE-LOADED HERE (spec 6.2 as amended; review F1). Every other
        // tier pushes its drop into the spawn override's `items`, which lands in the
        // corpse container core's death.ts builds - fine for trash and keepers,
        // because the player is standing there and can loot it. It is WRONG for the
        // lair boss: the clear sequence tears the whole area down about seven
        // seconds after this boss dies, so anything in its corpse is destroyed
        // before the player is ever given back input. The boss's payout is rolled
        // and GRANTED in the clear cutscene instead (Task 7's clear-payout module).
        // Leave a drop here as well and the run pays twice, once into a corpse
        // nobody can reach.
        const bossOverride = mintBossInstance(areaId, tierLevels.boss, rngFor(areaSeed, coordKey + ":boss"));
        if (bossOverride) {
            const spawned = tapestry.mobs.spawnMob({
                template: TIER_TEMPLATES.boss,
                roomId,
                override: bossOverride,
            });
            // Keep the S2-13 fix: a fleeing low-HP trash mob and the `wander`
            // behavior both refuse to route another mob into the boss room, so
            // first contact is never a 2v1.
            (tapestry as any).world.addRoomTag(roomId, "no_wander");
            const bossId = spawned && spawned.id ? spawned.id : null;
            if (bossId) {
                sealBoss(bossId, areaId);
                const templateId = publicTemplate(areaId);
                if (templateId) {
                    tapestry.events.publish("thread.boss.spawned", { templateId, bossId, roomId, areaId });
                }
            } else {
                // R3-F4: if spawnMob returns void, bossId is null, sealBoss is
                // skipped, nothing throws, and the lair boss stands UNSEALED - the
                // centrepiece gate of this whole design silently absent while the run
                // looks fine. The return shape is still a read-and-decide (see the
                // note below), but a wrong guess must not be silent.
                (tapestry as any).system?.warn(
                    "[oracle] lair boss in " + areaId + " could not be sealed: spawnMob returned no instance id. "
                    + "The seal gate is NOT active for this run. Use the room-scan fallback instead."
                );
            }
            lines.push(stirLine("boss", String(bossOverride.name || "something vast")));
            if (!sealBroken(areaId)) {
                lines.push("A seal holds this place shut. Steel will not reach what it protects until the keepers fall.");
            }
        }
    } else if (landmarkIndex >= 0 && !safeStart) {
        // Every other landmark keeps its miniboss.
        const mb = mintMinibossInstance(areaId, landmarkIndex, tierLevels.miniboss, rngFor(areaSeed, coordKey + ":miniboss"));
        if (mb) {
            const mbLootRng = rngFor(areaSeed, coordKey + ":miniboss-loot");
            if (rollItemDrop(item6, "miniboss", mbLootRng)) {
                const loot = mintItemInstance(areaId, tierLevels.miniboss, mbLootRng, coordKey, 0, item1, item6, { killerTier: "miniboss", roomBand: band });
                if (loot) {
                    if (!mb.items) { mb.items = []; }
                    mb.items.push(loot.id);
                }
            }
            tapestry.mobs.spawnMob({
                template: TIER_TEMPLATES.miniboss,
                roomId,
                override: mb,
            });
            lines.push(stirLine("miniboss", String(mb.name || "something")));
        }
    }

    const spawnRng = rngFor(areaSeed, coordKey + ":spawn");

    // 2. Charged-band elite: the band's effect text has promised "a
    // swell-capable mob" since 3.6 - the first density slot delivers it.
    let trashCount = density;
    if (band === "charged" && !safeStart && density > 0) {
        const elite = mintEliteInstance(areaId, tierLevels.trash, spawnRng, mob1);
        if (elite) {
            if (rollItemDrop(item6, "elite", spawnRng)) {
                const loot = mintItemInstance(areaId, tierLevels.trash, spawnRng, coordKey, 0, item1, item6, { killerTier: "elite", roomBand: band });
                if (loot) {
                    if (!elite.items) { elite.items = []; }
                    elite.items.push(loot.id);
                }
            }
            tapestry.mobs.spawnMob({
                template: TIER_TEMPLATES.elite,
                roomId,
                override: elite,
            });
            lines.push(stirLine("elite", String(elite.name || "something")));
            trashCount = density - 1;
        }
    }

    // 3. Ambient trash (0.3.x semantics: same stream keys, mint-vs-reuse set,
    // unconditional loot draw) + the dice-owned disposition axis.
    for (let i = 0; i < trashCount; i++) {
        let override: any;
        if (mintedMobTypes && shouldReuse(mintedMobTypes.size, spawnRng)) {
            const mintedArr: string[] = [];
            mintedMobTypes.forEach(function (t: string): void { mintedArr.push(t); });
            const reuseIdx = Math.floor(spawnRng() * mintedArr.length);
            override = mintMobInstanceByTypeId(areaId, mintedArr[reuseIdx], tierLevels.trash, spawnRng);
        } else {
            override = mintMobInstance(areaId, tierLevels.trash, spawnRng, mob1, Object.prototype.hasOwnProperty.call(CONTEXT_BUMP, band) ? CONTEXT_BUMP[band] : 0);
            if (override && mintedMobTypes) {
                mintedMobTypes.add(override.fromType);
            }
        }
        // Loot threshold draw is UNCONDITIONAL per iteration - same rng stream
        // position as 0.5.x; the THRESHOLD now reads from ITEM-6 (data, not a
        // constant) so trash's observable drop rate at the default (no-bump)
        // context stays exactly 0.35. spawnMob consumes no rng.
        const lootRoll = spawnRng();
        if (override && lootRoll < dropChanceFor(item6, "trash")) {
            const loot = mintItemInstance(areaId, tierLevels.trash, spawnRng, coordKey, i, item1, item6, { killerTier: "trash", roomBand: band });
            if (loot) {
                if (!override.items) { override.items = []; }
                override.items.push(loot.id);
            }
        }
        // Disposition draw is UNCONDITIONAL per iteration too (fixed stream
        // shape). Dice own the mix; the template carries the temperament.
        const disposition = rollDisposition(band, spawnRng);
        if (override) {
            tapestry.mobs.spawnMob({
                template: DISPOSITION_TEMPLATES[disposition],
                roomId,
                override,
            });
            lines.push(stirLine(disposition, String(override.name || "something")));
        }
    }

    return lines;
}

// ---------------------------------------------------------------------------
// populateEntry - creation-time population of the entry room (teleportEntity
// does NOT publish player.direction.moved, so the subscriber never fires for
// the landing). Entry is count 0: structurally boss-free, counter becomes 1.
// ---------------------------------------------------------------------------

export function populateEntry(areaId: string, entryRoomId: string): void {
    markPopulated(areaId, entryRoomId);
    populateRoom(entryRoomId, areaId);
}

// ---------------------------------------------------------------------------
// The first-visit trigger.
// ---------------------------------------------------------------------------

function capitalizeFirst(s: string): string {
    if (!s) { return s; }
    return s.charAt(0).toUpperCase() + s.slice(1);
}

export function registerPopulationHooks(): void {
    (tapestry as any).events.on("player.direction.moved", function (evt: any): void {
        try {
            const data = evt && evt.data;
            const entityId = data && data.entityId;
            const toRoom = data && data.toRoom;
            if (!entityId || !toRoom) {
                return;
            }
            const areaId = ensureAreaContext(toRoom);
            if (!areaId) {
                return; // not an oracle room - cheap refusal.
            }
            if (isPopulated(areaId, toRoom)) {
                return; // backtrack/revisit: spawns happen exactly once.
            }
            // Mark FIRST: a mid-spawn failure leaves an empty-but-marked room
            // (safe) rather than risking double spawns on the next entry.
            markPopulated(areaId, toRoom);
            const spawned = populateRoom(toRoom, areaId);
            for (let i = 0; i < spawned.length; i++) {
                (tapestry as any).world.send(entityId, capitalizeFirst(spawned[i]) + "\r\n");
            }
        } catch (_err) {
            // graceful: never throw into the engine loop.
        }
    });
}

registerPopulationHooks();

// ---------------------------------------------------------------------------
// Miniboss deaths advance the lair seal (spec 5.3). mob.death publishes AFTER
// the mob is removed, with evt.data = { templateId, mobName, roomId, corpseId,
// killerId }; templateId is the SPAWN template, so swell-miniboss is readable
// straight off it. noteMinibossSlain (Task 4) owns the player-facing
// messaging - it reports the remaining keeper count on every kill and the
// direction of the lair on the break - so this listener can discard the
// returned SealState without losing the readout: one caller, one place it
// speaks.
// ---------------------------------------------------------------------------
(tapestry as any).events.on("mob.death", function (evt: any): void {
    try {
        const data = (evt && evt.data) ? evt.data : {};
        const roomId = data.roomId;
        if (!roomId) { return; }
        if (String(data.templateId || "").indexOf("swell-miniboss") === -1) { return; }
        const areaId = getRoomArea(roomId);
        if (!areaId) { return; }
        const seal = noteMinibossSlain(areaId, roomId);
        const templateId = publicTemplate(areaId);
        if (templateId && seal.broken) {
            tapestry.events.publish("thread.shared.unsealed", { templateId, areaId, roomId });
        }
    } catch (_err) {
        // graceful: never throw into the engine loop.
    }
});

// ---------------------------------------------------------------------------
// "run.repop" listener (Task 10, spec 2.3: the death model flip)
//
// Discovered while building Task 12's SA1 scenario: `world.resetArea` (Task 1)
// wraps the engine's generic SpawnManager.RunAreaReset, which only repops
// mobs registered through the AUTHORED spawn-rule system (RegisterAreaSpawns/
// RegisterRoomSpawns) - the system example-pack-style content uses. Oracle
// mobs never go through that system; they are spawned lazily via
// `tapestry.mobs.spawnMob` on first visit (this file's registerPopulationHooks
// above), gated by the "visited" marker set (isPopulated/markPopulated) so
// each room spawns exactly once. `world.resetArea` is therefore a structural
// no-op for every oracle run area - confirmed empirically (a killed, warded
// mob's room stayed empty after `world.resetArea` with no repop of any kind).
//
// So core's death handler publishes "run.repop" on the Unraveling branch only
// (core cannot import oracle's population internals directly, oracle depends
// on core, never the reverse). This listener clears BOTH the in-memory
// visited cache (removeVisited) AND the FROZEN "visited" oracle table it
// lazily rehydrates from (removeVisited alone is NOT enough - it only drops
// the cache; the very next isPopulated() call reloads the same markers
// straight back off the persisted side-car, since removeVisited was designed
// for teardown of a DISCARDED area, where the persisted table is going away
// anyway - not for a live area, where it is not). Writing the table to empty
// entries first, then dropping the cache, is what actually makes the next
// real visit look like a first visit again - a fresh `populateRoom` call, a
// fresh mob instance, no `cap_cleared_*` (SA1).
//
// The entry room is repopulated immediately (mirrors startRun's own
// populateEntry call) since it is structurally boss-free (ambient-zero) and
// the player lands there right away; every other room in the run stays lazy
// (repops on the player's next real move into it, same as any first visit -
// consistent with how population already works everywhere else).
(tapestry as any).events.on("run.repop", function (evt: any): void {
    const data = (evt && evt.data) ? evt.data : {};
    const areaId = data.runAreaId;
    const entryRoomId = data.entryRoomId;
    if (!areaId) { return; }
    try {
        (tapestry as any).authoring.writeOracleTable({ areaId, kind: "visited", entries: [] });
    } catch (_err) {
        // graceful: an unwritable table only delays repop to the next reboot
        // rehydrate, never throws into the engine loop.
    }
    removeVisited(areaId);
    // Repop and the seal are the SAME switch (spec 2.3): the minibosses come back,
    // so the lair re-locks. A boss that respawns later is re-tagged by sealBoss's
    // own broken-check at spawn; a boss still standing from before is not, which
    // is correct - it dies to the fresh gauntlet or it does not.
    resetSeal(areaId);
    if (entryRoomId) {
        populateEntry(areaId, entryRoomId);
    }
    // Restate the objective (spec 5.4; review R2-F3). This is the third surface
    // that needs it and the one where it matters most: the seal just went from
    // broken back to N keepers and every one of them is alive again. Saying
    // nothing here means the run materially reset in silence, which is the
    // "objective is invisible" complaint reappearing at the worst moment.
    const playerId = data.entityId;
    if (playerId) {
        const objective = objectiveLine(areaId);
        if (objective !== "") {
            (tapestry as any).world.send(playerId, objective + "\r\n");
        }
    }
});
