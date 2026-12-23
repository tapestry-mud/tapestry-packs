// area-gen.ts - Roll + create a solo oracle area (v3: geometry eager, spawns lazy).
//
// createSoloArea is the sole entry point called by the solo flow.
//
// CREATION FLOW (v3):
//   1. Roll area seed (or accept a forced seed - the shareable-seed seam) +
//      target_rooms from the chosen size band. Create the area authoring record,
//      persist seed/level_range/reset_interval (T5).
//   2. fillTables (LLM burst: places, landmarks, mobs/boss/items, sector pools,
//      scars) or bakedTables (LLM-off). normalizeTables guarantees K landmarks +
//      K sector pool-sets either way.
//   3. Freeze every table to disk (T4/T6), including the "structure" table that
//      carries target_rooms (the area-attribute seam whitelists only
//      level_range/reset_interval/wip/seed, so the size fact rides a table).
//   4. mintAreaGeometry: create EVERY reachable room + real two-way exits.
//      No stubs exist. Sub-second pure composition.
//   5. populateEntry (teleportEntity does not fire the population trigger),
//      then teleport the player in. Every other room populates on first
//      arrival via population.ts.
//
// Dice own FACTS: seed, target_rooms, landmark placement, sectors, edges,
// direction words. LLM owns DRESSING: names, bespoke landmark prose, sector
// pools, scar lines. All LLM work happens in the burst before the player lands.

import * as tapestry from "@tapestry/engine";
import { splitmix64 } from "./prng.js";
import { seededAreaName } from "./area-namer.js";
import { addOwnedRun } from "./owned-runs.js";
import { soloAreaBiomePalette } from "./roster.js";
import { runKey, setRunState } from "./run-state.js";
import { setAreaState, getAreaState } from "./area-state.js";
import { buildAreaSixAxis } from "./six-axis.js";
import { fillTables, bakedTables, normalizeTables, BAKED_SET_IDS, type OracleTableData } from "./oracle-tables.js";
import { rollTargetRooms, landmarkCount, placeLandmarks } from "./structure.js";
import { mintAreaGeometry } from "./geometry-mint.js";
import { populateEntry } from "./population.js";
import { EMPTY_ROSTER } from "./area-context.js";
import { getTemplate, registerTemplate, type ThreadTemplate } from "./template-registry.js";
import { clearAreaCaches } from "./area-teardown.js";
import { runEntryRoomId, RUN_NAMESPACE } from "./run-entry.js";
import { furthestLandmarkIndex } from "./lair.js";
import { publicTemplate, markPublicReady, isPublicRun, openPublicRun, publicAdmission } from "./public-run.js";
import { initSeal, objectiveLine } from "./seal.js";
import { normalRunLevel, unravelingRunLevel, type PortalBand } from "./level-resolution.js";

// Re-exported so area-gen.ts remains the documented module-scope home for the shared
// entry-room derivation (Task 5, D6 / validate-plan R2 LOW); the implementation itself
// lives in run-entry.ts, which has no engine-touching imports and is golden-testable
// under plain node (area-gen.ts pulls in population.js, which registers engine hooks
// at import time and cannot be loaded outside the Jint sandbox) - same split as
// population.ts/spawn-level.ts.
export { runEntryRoomId } from "./run-entry.js";

// ---------------------------------------------------------------------------
// Configurable constants
// ---------------------------------------------------------------------------

/** Ticks between flavor messages. Tick = 100ms -> 15 ticks = ~1.5s. */
const FLAVOR_INTERVAL = 15;

/**
 * Hard abort ceiling for the flavor-wait loop (~5 min). Generous because the teleport is
 * tied to room READINESS (mint completion), not to this timer - a slow LLM burst completes
 * and teleports whenever it lands. The v3 burst is 6+K calls (K = landmark count), which
 * on a slow local model runs 3-4 minutes for a school area - the old ~90s ceiling fired
 * mid-burst. This ceiling only fires on a true hang, and on expiry it aborts gracefully
 * (a message, no teleport) rather than stranding the player in a room that does not
 * exist yet.
 */
const MAX_TICKS = 3000;

// ---------------------------------------------------------------------------
// Flavor messages shown while tables are being filled.
// ---------------------------------------------------------------------------

const FLAVOR: string[] = [
    "Weaving the Pattern...",
    "Consulting the Dice...",
    "Tracing Ancient Paths...",
    "Reading Forgotten Omens...",
    "Binding Threads of Fate...",
    "Calling Upon Old Magic...",
    "Turning the Wheel...",
    "Shaping the Realm...",
    "Drawing Strange Portents...",
    "Whispering to the Void...",
    "Summoning Possibilities...",
    "Scribing New Legends...",
    "Seeking Hidden Truths...",
    "Awakening Sleeping Powers...",
    "Testing the Bounds of Reality...",
    "Bargaining with Destiny...",
    "Rearranging the Tapestry...",
    "Disturbing Ancient Things...",
    "Uncovering Lost Secrets...",
    "Drawing Back the Veil...",
    "Weaving New Threads...",
    "Knotting Loose Ends...",
    "Following the Pattern...",
    "Spinning Fresh Threads...",
    "Untangling Possibilities...",
    "Tightening the Weave...",
    "Coloring the Tapestry...",
    "Finding Missing Threads...",
    "Repairing the Loom...",
    "Threading New Destinies...",
    "Pulling at Fate's Edges...",
    "Expanding the Pattern...",
    "Stitching Together Legends...",
    "Mending Ancient Tears...",
    "Tracing the Great Design...",
];

// ---------------------------------------------------------------------------
// Pending generation state: keyed by playerId.
// ---------------------------------------------------------------------------

interface PendingGen {
    entryRoomId: string;
    ticks: number;
    idx: number;
}

const pending: Record<string, PendingGen> = {};

// ---------------------------------------------------------------------------
// createSoloArea
//
// actor:            the command actor (entityId, roomId, send)
// idea:             user-supplied area idea hint (null/blank = "the wilds").
// name:             display name (null = idea).
// minLevel/maxLevel: level range.
// targetNamespace:  destination pack namespace prefix for room ids.
// bakedSetId:       LLM-off table set.
// sizeBand:         "school" | "standard" | "epic" (target_rooms band).
// forcedSeed:       optional explicit seed (shareable seeds + determinism
//                   proofs); null rolls from time x player as before.
// packName:         destination pack name, recorded on the owned-runs entry.
// ---------------------------------------------------------------------------

export function createSoloArea(
    actor: any,
    idea: string | null,
    name: string | null,
    minLevel: number,
    maxLevel: number,
    targetNamespace: string = "oracle-run",
    bakedSetId: string = BAKED_SET_IDS[0],
    sizeBand: string = "standard",
    forcedSeed: number | null = null,
    packName: string = ""
): void {
    // -----------------------------------------------------------------------
    // Step 1: Roll the area seed + target_rooms. STREAM CONTRACT: exactly ONE
    // rng() draw happens before the biome palette derivation -
    // soloAreaBiomePalette replays that single draw on reload, so it must
    // never drift. The target_rooms roll IS that draw (it replaced the old
    // size_target roll at the same stream position).
    // -----------------------------------------------------------------------

    const now = Date.now();
    const playerIdHash = simpleHash(String(actor.entityId));
    const areaSeed = forcedSeed !== null ? (forcedSeed >>> 0) : ((now ^ playerIdHash) >>> 0);

    const rng = splitmix64(areaSeed);
    const targetRooms = rollTargetRooms(sizeBand, rng());
    const k = landmarkCount(targetRooms);

    // Unique bare area id. Deterministic slug from seed.
    const areaSlug = targetNamespace + "-" + (areaSeed >>> 0).toString(16);

    // Theme (LLM dressing input) keeps its generic fallback. The DISPLAY name gets the
    // seeded namer when the player supplied neither an idea nor a name - "the wilds" was
    // the same string on every blank run.
    const ideaGiven = !!(idea && idea.trim() !== "");
    const nameGiven = !!(name && name.trim() !== "");
    const ideaHint = ideaGiven ? idea!.trim() : "the wilds";
    let nameHint: string;
    if (nameGiven) {
        nameHint = name!.trim();
    } else if (ideaGiven) {
        nameHint = ideaHint;
    } else {
        nameHint = seededAreaName(areaSeed);
    }
    const levelRange: [number, number] = [minLevel, maxLevel];

    const created = tapestry.authoring.createArea(areaSlug, nameHint);
    if (!created) {
        actor.send("Could not create oracle area. Try again.\r\n");
        return;
    }

    // Persist seed to area.yaml (T5 seam) - used on reload/share.
    tapestry.authoring.setAreaAttribute(areaSlug, "seed", String(areaSeed));
    tapestry.authoring.setAreaAttribute(areaSlug, "level_range", minLevel + "," + maxLevel);
    // Repop ON: drives the engine consequence overlay's ephemeral eviction
    // (looted clears on repop). reset_interval is in engine ticks (100ms);
    // effective interval = reset_interval * occupied_modifier (default 3.0).
    tapestry.authoring.setAreaAttribute(areaSlug, "reset_interval", "2000");

    tapestry.authoring.setAreaTheme(areaSlug, ideaHint);
    tapestry.authoring.setAreaShort(areaSlug, "An area, level " + minLevel + "-" + maxLevel + ".");
    tapestry.authoring.setAreaDescription(
        areaSlug,
        "The " + nameHint + " stretches before you. Levels " + minLevel + " to " + maxLevel + "."
    );

    // -----------------------------------------------------------------------
    // Step 2: Biome palette (seed-driven, shared derivation with reload).
    // -----------------------------------------------------------------------

    const biomePalette = soloAreaBiomePalette(areaSeed);
    const playerId = actor.entityId;

    // -----------------------------------------------------------------------
    // Step 3: Flavor-wait loop (LLM path can be slow; the teleport is tied to
    // readiness, never to this timer).
    // -----------------------------------------------------------------------

    pending[playerId] = {
        entryRoomId: targetNamespace + ":" + areaSlug + "-entry",
        ticks: 0,
        idx: 0,
    };

    let handle: string;

    const step = function () {
        const gen = pending[playerId];
        if (!gen) {
            tapestry.schedule.cancel(handle);
            return;
        }
        gen.ticks += FLAVOR_INTERVAL;
        if (gen.ticks >= MAX_TICKS) {
            tapestry.schedule.cancel(handle);
            delete pending[playerId];
            tapestry.world.send(playerId, "The oracle's weaving falters. Try `solo` again in a moment.");
            return;
        }
        tapestry.world.send(playerId, FLAVOR[gen.idx % FLAVOR.length]);
        gen.idx += 1;
    };

    handle = tapestry.schedule.every(FLAVOR_INTERVAL, step);

    // -----------------------------------------------------------------------
    // Step 4: Front-loaded table fill (LLM burst or baked set).
    // -----------------------------------------------------------------------

    const ideaStr = ideaHint;
    const llmEnabled = tapestry.authoring.recommendEnabled && tapestry.authoring.recommendEnabled();

    if (!llmEnabled) {
        const tables = bakedTables(bakedSetId);
        onReadyTables(tables);
        return;
    }

    fillTables(ideaStr, levelRange, k, areaSeed, onReadyTables);

    function onReadyTables(tables: OracleTableData[]): void {
        // -------------------------------------------------------------------
        // Step 5: Normalize (K landmarks + K sector pool-sets guaranteed for
        // both paths), add the structure table, freeze everything to disk.
        // -------------------------------------------------------------------

        const normalized = normalizeTables(tables, k, areaSeed);
        normalized.push({
            kind: "structure",
            entries: [{ w: 10, id: "target-rooms", name: "target_rooms", desc: String(targetRooms) }],
        });

        for (let i = 0; i < normalized.length; i++) {
            const t = normalized[i];
            (tapestry as any).authoring.writeOracleTable({
                areaId: areaSlug,
                kind: t.kind,
                entries: t.entries,
            });
        }

        // -------------------------------------------------------------------
        // Step 6: Area state + eager geometry mint (CHUNKED across ticks -
        // the engine caps a Jint entry at 5s and side-car writes are
        // synchronous) + entry population, then Step 7 teleports on the mint
        // completion callback (tied to readiness, never to the flavor timer).
        // -------------------------------------------------------------------

        buildArea(actor, areaSlug, areaSeed, levelRange, biomePalette, ideaHint, targetNamespace, targetRooms, function (): void {
            const gen = pending[playerId];
            if (gen) {
                tapestry.schedule.cancel(handle);
                delete pending[playerId];

                // Ownership: recorded once the graph exists, so roomCount is the real
                // minted count rather than the rolled target. Powers `solo list` and
                // authorizes `solo discard <n>`.
                const minted = (tapestry as any).authoring.getAreaRooms(areaSlug);
                addOwnedRun(playerId, {
                    areaId: areaSlug,
                    name: nameHint,
                    levelRange: levelRange,
                    roomCount: minted ? minted.length : targetRooms,
                    seed: areaSeed,
                    packName: packName,
                });

                tapestry.world.teleportEntity(playerId, gen.entryRoomId);
                tapestry.world.send(playerId, "The pattern settles into place around you.");
                tapestry.admin.executeAs(playerId, "look");
            }
        });
    }
}

// ---------------------------------------------------------------------------
// buildArea
//
// Registers run state + area state, mints the whole room graph (real two-way
// exits, zero stubs), and populates the entry room. The entry room id is
// fixed: targetNamespace + ":" + areaSlug + "-entry".
// ---------------------------------------------------------------------------

function buildArea(
    actor: any,
    areaSlug: string,
    areaSeed: number,
    levelRange: [number, number],
    biomePalette: string[],
    ideaHint: string,
    targetNamespace: string,
    targetRooms: number,
    onBuilt: () => void
): void {
    const entryRoomId = targetNamespace + ":" + areaSlug + "-entry";

    // Run state before population: the cell proves the run is live (populateRoom
    // bails without one) and keys teardown.
    const stateKey = runKey(actor.entityId, areaSlug);
    setRunState(stateKey, { runAreaId: areaSlug });

    // Every area is six-axis: authored theme keeps its set; any other area
    // assembles ROOM-2 from its frozen prose + scars tables (frozen above).
    const themeDir = ideaHint && ideaHint.toLowerCase().indexOf("underdeep") !== -1 ? "endless-underdeep" : "";
    const proseTable = (tapestry as any).oracle.table(areaSlug + ":prose");
    const scarsTable = (tapestry as any).oracle.table(areaSlug + ":scars");
    setAreaState(areaSlug, {
        areaId: areaSlug,
        areaSeed,
        biomePalette,
        theme: ideaHint,
        levelRange,
        runLevel: levelRange[0],
        targetNamespace,
        areaSlug,
        runStateKey: stateKey,
        targetRooms,
        roster: EMPTY_ROSTER,
        sixAxis: buildAreaSixAxis(themeDir, proseTable ? proseTable.entries : [], scarsTable ? scarsTable.entries : []),
    });

    // Eager geometry: every reachable room + real two-way exits. No stubs.
    // Chunked across ticks; entry population + the caller's teleport ride the
    // completion callback (teleport does not fire the population trigger).
    const state = getAreaState(areaSlug);
    if (!state) { return; }
    mintAreaGeometry(state, function (): void {
        populateEntry(areaSlug, entryRoomId);
        onBuilt();
    });
}

// ---------------------------------------------------------------------------
// isAdmin - the same PRIVILEGE-role check commands/solo.ts uses for its admin
// escape hatch (`solo discard <areaId>`). "player"/"mob" are actor-type roles;
// admin/builder are privilege roles - holding either qualifies.
// ---------------------------------------------------------------------------

function isAdmin(actor: any): boolean {
    return actor.hasRole("admin") || actor.hasRole("builder");
}

// ---------------------------------------------------------------------------
// bakeTemplate
//
// Admin bench: runs Steps 1-5 of the old one-shot flow (roll seed, fillTables/
// bakedTables, normalizeTables, freeze tables) against a TEMPLATE area id, with
// no player, no teleport, no pending-gen/flavor state. Registers the draft
// template (Task 4) once tables land. Geometry is NOT minted here - it is a
// cheap per-run step the admin exercises by starting a run (`startRun`).
// ---------------------------------------------------------------------------

export function bakeTemplate(
    actor: any,
    idea: string | null,
    name: string | null,
    bandFloor: number,
    bandCap: number,
    sizeBand: string,
    deathMode: "grind" | "unraveling",
    forcedSeed: number | null
): void {
    const now = Date.now();
    const playerIdHash = simpleHash(String(actor.entityId));
    const areaSeed = forcedSeed !== null ? (forcedSeed >>> 0) : ((now ^ playerIdHash) >>> 0);
    const templateId = "oracle-week-" + (areaSeed >>> 0).toString(16);
    const rng = splitmix64(areaSeed);
    const targetRooms = rollTargetRooms(sizeBand, rng());
    const k = landmarkCount(targetRooms);
    const ideaHint = (idea && idea.trim() !== "") ? idea.trim() : "the wilds";
    const nameHint = (name && name.trim() !== "") ? name.trim() : ideaHint;

    const created = tapestry.authoring.createArea(templateId, nameHint);
    if (!created) {
        // Already baked with this seed - treat as re-bake, continue to overwrite tables.
    }
    tapestry.authoring.setAreaAttribute(templateId, "seed", String(areaSeed));
    tapestry.authoring.setAreaAttribute(templateId, "level_range", bandFloor + "," + bandCap);
    tapestry.authoring.setAreaAttribute(templateId, "wip", "true"); // draft = wip
    tapestry.authoring.setAreaTheme(templateId, ideaHint);
    tapestry.authoring.setAreaShort(templateId, "A thread template, level " + bandFloor + "-" + bandCap + ".");
    tapestry.authoring.setAreaDescription(
        templateId,
        "The " + nameHint + " waits to be woven. Levels " + bandFloor + " to " + bandCap + "."
    );

    const llmEnabled = tapestry.authoring.recommendEnabled && tapestry.authoring.recommendEnabled();
    const finish = function (tables: OracleTableData[]): void {
        const normalized = normalizeTables(tables, k, areaSeed);
        normalized.push({
            kind: "structure",
            entries: [{ w: 10, id: "target-rooms", name: "target_rooms", desc: String(targetRooms) }],
        });
        for (let i = 0; i < normalized.length; i++) {
            (tapestry as any).authoring.writeOracleTable({
                areaId: templateId,
                kind: normalized[i].kind,
                entries: normalized[i].entries,
            });
        }
        registerTemplate({
            templateId, name: nameHint, seed: areaSeed, bandFloor, bandCap, sizeBand,
            bakedSetId: BAKED_SET_IDS[0], state: "draft", deathMode,
        });
        actor.send("Template " + nameHint + " baked as draft (" + templateId + ").\r\n");
        actor.send("Playtest: tapestry start " + templateId + " " + bandFloor + "\r\n");
        actor.send("Open it: mint flip " + templateId + "\r\n");
    };

    if (!llmEnabled) {
        finish(bakedTables(BAKED_SET_IDS[0]));
        return;
    }
    fillTables(ideaHint, [bandFloor, bandCap], k, areaSeed, finish);
}

// ---------------------------------------------------------------------------
// Table kinds a baked/filled template freezes (Steps 1-5, area-gen Step 5 +
// the structure push in bakeTemplate/createSoloArea). instantiateRunArea
// copies exactly these from the template area onto the run's own area id so
// every reader that keys tables off ITS OWN areaId (geometry-mint.ts,
// resolver.ts, a rebooted area-context.ts reload) keeps working unmodified -
// the run area LOOKS self-contained on disk even though the data source was
// the template. "visited"/"grants" are per-run population state, never baked,
// and are deliberately excluded.
// ---------------------------------------------------------------------------

const RUN_TABLE_KINDS = ["places", "landmarks", "mobs", "boss", "items", "prose", "sectors", "scars", "structure"];

function copyTemplateTables(templateId: string, runAreaId: string): void {
    for (let i = 0; i < RUN_TABLE_KINDS.length; i++) {
        const kind = RUN_TABLE_KINDS[i];
        const t = (tapestry as any).oracle.table(templateId + ":" + kind);
        if (t && t.entries) {
            (tapestry as any).authoring.writeOracleTable({ areaId: runAreaId, kind, entries: t.entries });
        }
    }
}

/** Reads target_rooms back off a frozen "structure" table (same parse as
 *  area-context.ts's reload path). Defaults to 40 when absent. */
function readTargetRooms(areaId: string): number {
    const structTable = (tapestry as any).oracle.table(areaId + ":structure");
    if (structTable && structTable.entries) {
        for (let i = 0; i < structTable.entries.length; i++) {
            const e = structTable.entries[i];
            if (e && String(e.id) === "target-rooms") {
                const t = parseInt(String(e.desc), 10);
                if (!isNaN(t) && t > 0) { return t; }
            }
        }
    }
    return 40;
}

// ---------------------------------------------------------------------------
// teardownRun
//
// Deletes a run area (engine sweep + this pack's own in-memory caches, the
// same two-step solo.ts's `solo discard` uses) and clears the player's active-
// run pointer. Exported for Task 13's leave/recall listeners below; used here
// by startRun to enforce "one active run per player" (spec 3.1a). Death no
// longer calls this (Task 10, spec 2.3): the Unraveling resets a run in place
// instead of tearing it down.
//
// Mirrors solo.ts's `solo discard` failure handling exactly (review finding 3,
// fix-plan pass on Task 5): if the engine sweep (authoring.deleteArea) fails,
// ABORT - do NOT clear oracle_active_run and do NOT touch the in-memory
// caches. Clearing the pointer unconditionally would orphan the run area
// (unreachable by pointer, since the pointer got cleared anyway) with no
// surfaced failure, exactly the gap the leave/recall listeners would
// otherwise inherit silently. Returns whether the teardown actually happened,
// so callers can react the same way `solo discard` does (message + abort,
// nothing changed) instead of proceeding as if it succeeded.
// ---------------------------------------------------------------------------

export function teardownRun(playerId: string, runAreaId: string): boolean {
    if (isPublicRun(runAreaId)) {
        tapestry.world.setProperty(playerId, "oracle_active_run", "");
        tapestry.returnaddress.clear(playerId);
        return true;
    }
    const swept = (tapestry as any).authoring.deleteArea(runAreaId);
    if (!swept) {
        (tapestry as any).system?.warn("[oracle] teardownRun: sweep failed for " + runAreaId + " (player " + playerId + "); oracle_active_run left untouched.");
        return false;
    }
    clearAreaCaches(runAreaId);
    (tapestry as any).world.setProperty(playerId, "oracle_active_run", "");
    return true;
}

// ---------------------------------------------------------------------------
// "return.used" / "player.teleported" listeners (Task 13's abandon-path
// teardown seam: core publishes an exit event, oracle listens and finishes
// the teardown, since core cannot import oracle (oracle depends on core,
// never the reverse). Death no longer tears the run down at all (Task 10,
// spec 2.3 - the Unraveling resets in place via "run.repop" instead), so
// voluntary abandon via leave/recall is the only path left that ends a run
// through teardownRun.
//
// Neither leave.ts nor recall.ts knows or cares whether the player is mid-run
// - they fire their event unconditionally on every use. So unlike a death-path
// listener (which would only ever fire already mid-run by construction), these
// two listeners must read oracle_active_run themselves and no-op when it is
// empty (not in a run - ordinary hub/world leave/recall, nothing to tear down).
//
// "return.used" (leave.ts, core/scripts/commands/leave.ts): published on
// every successful `leave`, carrying {entityId, fromRoomId, toRoomId}.
// "player.teleported" (recall.ts, core/scripts/commands/recall.ts): published
// on every successful `recall`, carrying {entityId}. Confirmed by reading
// both files - this is the ONLY publish site for each event in this repo
// (groups.ts also listens on "player.teleported" for follow-state, but does
// not publish it), so neither listener risks firing on an unrelated event.
// ---------------------------------------------------------------------------

function teardownActiveRunOnExit(entityId: string | undefined): void {
    if (!entityId) { return; }
    const raw = (tapestry as any).world.getProperty(entityId, "oracle_active_run") || "";
    if (raw === "") { return; } // not in a run - nothing to tear down
    const runAreaId = String(raw).split("|")[0];
    if (!runAreaId) { return; }
    teardownRun(entityId, runAreaId);
}

(tapestry as any).events.on("return.used", function (evt: any): void {
    const data = (evt && evt.data) ? evt.data : {};
    teardownActiveRunOnExit(data.entityId);
});

(tapestry as any).events.on("player.teleported", function (evt: any): void {
    const data = (evt && evt.data) ? evt.data : {};
    teardownActiveRunOnExit(data.entityId);
});

// ---------------------------------------------------------------------------
// startRun
//
// Optional public destinations reuse the area's NPCs and seal. A player
// owns only their individual entry and exit records. Private runs retain
// the original per-player lifecycle below.
// Per-player run start: numeric, no LLM. The level DIAL is deleted (spec 2.1) -
// entry is walking through a portal, so there is no argument to supply and no band
// window to validate against a typed number. The caller (threadwalker's portal
// fixture) hands over the portal's wiring and the mode; this resolves the level,
// tears down any prior active run (one run per player, spec 3.1a), mints a fresh
// per-player run area from the template seed, sets the return-address to the room
// the player walked in FROM, records oracle_active_run, then hands off to
// instantiateRunArea.
//
// Returns true when the run started. A false return means nothing changed and the
// player is still standing where they were - the caller must not narrate a transit.
// ---------------------------------------------------------------------------

export function startRun(
    actor: any,
    templateId: string,
    band: PortalBand,
    mode: "normal" | "unraveling",
    returnRoomId: string,
    shared = false
): boolean {
    const tpl = getTemplate(templateId);
    if (!tpl) {
        actor.send("That thread is not woven yet.\r\n");
        return false;
    }
    if (tpl.state !== "open" && !isAdmin(actor)) {
        actor.send("That thread is not open yet.\r\n");
        return false;
    }

    const playerId = actor.entityId;
    const playerLevel = tapestry.progression.getLevel(playerId, "combat") || 1;
    const level = mode === "unraveling"
        ? unravelingRunLevel(band)
        : normalRunLevel(playerLevel, band);

    // Never pull a thread from inside a thread. The return-address below captures
    // the caller's room, and the prior-run teardown deletes that area moments
    // later - so a nested start would leave `leave` pointing at a room that no
    // longer exists, and TeleportEntity removes an entity from its old room BEFORE
    // it null-checks the target, stranding the player in no room at all.
    if (String(returnRoomId || "").indexOf(RUN_NAMESPACE + ":") === 0) {
        actor.send("You are still walking a thread. Leave it or recall to end it, then pull another.\r\n");
        return false;
    }

    const priorRaw = (tapestry as any).world.getProperty(playerId, "oracle_active_run");
    if (priorRaw) {
        const previous = String(priorRaw).split("|")[0];
        if (isPublicRun(previous) && publicAdmission(previous) === "forming") {
            actor.send("The passage is still forming.\r\n");
            return false;
        }
    }
    if (priorRaw) {
        const priorAreaId = String(priorRaw).split("|")[0];
        if (priorAreaId) {
            const torn = teardownRun(playerId, priorAreaId);
            if (!torn) {
                actor.send("Could not clear your prior thread run. Nothing was changed.\r\n");
                return false;
            }
        }
    }

    const isShared = shared && mode === "normal";
    const runSlug = isShared
        ? "oracle-run-public-" + simpleHash(templateId).toString(16) + "-" + (tpl.seed >>> 0).toString(16)
        : "oracle-run-" + (tpl.seed >>> 0).toString(16) + "-" + simpleHash(String(playerId)).toString(16);
    const admission = isShared ? publicAdmission(runSlug) : "create";
    if (admission === "forming") {
        actor.send("The passage is forming. Try the door again in a moment.\r\n");
        return false;
    }
    if (admission === "wait") {
        actor.send("This thread is complete. The door will reopen when everyone inside leaves.\r\n");
        return false;
    }
    if (admission === "reset") {
        if (!(tapestry as any).authoring.deleteArea(runSlug)) {
            actor.send("The door is still settling. Try again in a moment.\r\n");
            return false;
        }
        clearAreaCaches(runSlug);
    }
    const entryRoomId = runEntryRoomId(runSlug);

    tapestry.returnaddress.set(String(playerId), returnRoomId);
    // The composite is the SOLE carrier of mode and respawn point for the core
    // death handler: "<runAreaId>|<mode>|<entryRoomId>". Mode is now normal or
    // unraveling; core treats an unknown value (including a legacy "grind") as
    // normal. Do NOT also stash the mode on AreaState.
    (tapestry as any).world.setProperty(playerId, "oracle_active_run", runSlug + "|" + mode + "|" + entryRoomId);
    // The thread's own identity, so the clear sequence knows which thread to grant
    // and where to send the player back to.
    (tapestry as any).world.setProperty(playerId, "oracle_run_template", templateId);
    (tapestry as any).world.setProperty(playerId, "oracle_run_return", returnRoomId);

    if (admission === "join") {
        if (!tapestry.world.getRoomName(entryRoomId) || !tapestry.world.teleportEntity(playerId, entryRoomId)) {
            teardownRun(playerId, runSlug);
            actor.send("The passage has not formed yet. Try again shortly.\r\n");
            return false;
        }
        tapestry.admin.executeAs(playerId, "look");
        actor.send(objectiveLine(runSlug) + "\r\n");
        tapestry.world.sendToRoom(entryRoomId, actor.name + " steps through the shared door.\r\n");
        return true;
    }
    if (isShared) {
        openPublicRun(runSlug, templateId);
        tapestry.events.publish("thread.shared.opened", { areaId: runSlug, templateId });
    }
    instantiateRunArea(actor, tpl, runSlug, isShared ? band.min : level);
    return true;
}

// ---------------------------------------------------------------------------
// instantiateRunArea
//
// The extracted buildArea-equivalent path for a per-player run: creates the
// run's own area record, COPIES the template's frozen tables onto it (no LLM,
// no re-roll - geometry-mint.ts and resolver.ts both key table reads off
// their caller's OWN areaId, so this keeps them unmodified), sets AreaState
// with runLevel = the player-dialed level (levelRange stays the template's
// authored band window - spawnLevel, Task 2, prefers runLevel), mints
// geometry + populates entry, then teleports on the mint completion callback.
//
// runLevel feeds ONLY the spawn/stat path (population.ts's spawnLevel). It is
// never passed to mintAreaGeometry or any roster-selection call here - both
// key on areaSeed + targetRooms/sizeBand alone, so two runs from the same
// template mint IDENTICAL geometry and IDENTICAL roster identity regardless
// of the level each player dialed (spec 3.1's determinism claim).
// ---------------------------------------------------------------------------

function instantiateRunArea(
    actor: any,
    tpl: ThreadTemplate,
    runSlug: string,
    level: number
): void {
    const playerId = actor.entityId;
    const origin = actor.roomId;

    // Register the RUN_NAMESPACE destination pack before minting rooms into it -
    // createRoom only accepts a registered namespace (the same createPack step
    // solo-flow.ts does before calling createSoloArea). PackNamespace() maps a
    // slash-free pack name to itself, so createPack(RUN_NAMESPACE) registers
    // EXACTLY "oracle-run" - the same constant runEntryRoomId derives from.
    // Idempotent: a namespace already registered short-circuits to a cheap
    // lookup, so calling this on every run start is safe.
    (tapestry as any).authoring.createPack(RUN_NAMESPACE);

    const created = tapestry.authoring.createArea(runSlug, tpl.name);
    if (!created) {
        // Same player restarting the same template (runSlug is player+template stable) -
        // reuse the existing area record, continue to overwrite its tables below.
    }
    tapestry.authoring.setAreaAttribute(runSlug, "seed", String(tpl.seed));
    tapestry.authoring.setAreaAttribute(runSlug, "level_range", tpl.bandFloor + "," + tpl.bandCap);
    tapestry.authoring.setAreaAttribute(runSlug, "reset_interval", "2000");

    const templateArea = (tapestry as any).area && (tapestry as any).area.get(tpl.templateId);
    const theme = templateArea && typeof templateArea.theme === "string" && templateArea.theme !== ""
        ? templateArea.theme
        : tpl.name;
    tapestry.authoring.setAreaTheme(runSlug, theme);
    const levelLabel = tpl.bandFloor === tpl.bandCap
        ? "Level " + tpl.bandFloor
        : "Levels " + tpl.bandFloor + " to " + tpl.bandCap;
    tapestry.authoring.setAreaShort(runSlug, tpl.name + ". " + levelLabel + ".");
    tapestry.authoring.setAreaDescription(runSlug, tpl.name + " unfolds before you. " + levelLabel + ".");

    copyTemplateTables(tpl.templateId, runSlug);
    const targetRooms = readTargetRooms(runSlug);
    const biomePalette = soloAreaBiomePalette(tpl.seed);

    const stateKey = runKey(playerId, runSlug);
    setRunState(stateKey, { runAreaId: runSlug });

    const themeDir = theme.toLowerCase().indexOf("underdeep") !== -1 ? "endless-underdeep" : "";
    const proseTable = (tapestry as any).oracle.table(runSlug + ":prose");
    const scarsTable = (tapestry as any).oracle.table(runSlug + ":scars");

    setAreaState(runSlug, {
        areaId: runSlug,
        areaSeed: tpl.seed,
        biomePalette,
        theme,
        levelRange: [tpl.bandFloor, tpl.bandCap],
        runLevel: level,
        targetNamespace: RUN_NAMESPACE,
        areaSlug: runSlug,
        runStateKey: stateKey,
        targetRooms,
        roster: EMPTY_ROSTER,
        sixAxis: buildAreaSixAxis(themeDir, proseTable ? proseTable.entries : [], scarsTable ? scarsTable.entries : []),
    });

    // The seal counts the landmarks that are NOT the lair (spec 5.3). Same pure
    // f(seed) placement population.ts recomputes per room, so the two can never
    // disagree about how many keepers there are.
    const runLandmarks = placeLandmarks(tpl.seed, targetRooms);
    const lairIdx = furthestLandmarkIndex(runLandmarks);
    initSeal(runSlug, lairIdx >= 0 ? runLandmarks.length - 1 : 0);

    const state = getAreaState(runSlug);
    if (!state) { return; }
    const entryRoomId = runEntryRoomId(runSlug);
    mintAreaGeometry(state, function (): void {
        populateEntry(runSlug, entryRoomId);
        if (isPublicRun(runSlug)) {
            markPublicReady(runSlug);
            // The visitor may have moved or recalled while the rooms were being minted.
            if (String(tapestry.world.getProperty(playerId, "oracle_active_run") || "").split("|")[0] !== runSlug) {
                return;
            }
            if (tapestry.world.getEntityRoomId(playerId) !== origin ||
                !tapestry.world.getRoomName(entryRoomId) || !tapestry.world.teleportEntity(playerId, entryRoomId)) {
                teardownRun(playerId, runSlug);
                return;
            }
            actor.send("The weave gives like water. You step through.\r\n");
            tapestry.admin.executeAs(playerId, "look");
            actor.send(objectiveLine(runSlug) + "\r\n");
            return;
        }
        // Short transit beat, then the teleport. The teleport belongs in
        // onComplete and never at cutscene start (weaver-opener.js:66's warning):
        // a player who disconnects mid-beat must not land inside a run they never
        // arrived in. A thread start has no LLM in it, so this is a door, not a
        // loading screen - keep it to three beats.
        const beats = [
            { text: "You put a hand to the weave and it gives, the way water gives.", pauseAfter: 12 },
            { text: "Thread closes over you. Somewhere far off, a pattern takes your weight.", pauseAfter: 12 },
            { text: "Then ground.", pauseAfter: 0 },
        ];
        (tapestry as any).cutscene.play(playerId, beats, { skippable: true }, function (): void {
            try {
                tapestry.world.teleportEntity(playerId, entryRoomId);
                tapestry.admin.executeAs(playerId, "look");
                // Spec 5.4: the run STATES ITS OBJECTIVE ON ENTRY. Without this the
                // player arrives knowing only that they are somewhere, which is
                // section 1's complaint ("the objective is invisible") surviving the
                // fix that was supposed to remove it (review F3). The seal total is
                // already known here - initSeal ran at mint - so this is a readout,
                // not new machinery. It goes AFTER the look so it is the last thing
                // on screen rather than something the room description buries.
                const objective = objectiveLine(runSlug);
                if (objective !== "") {
                    tapestry.world.send(playerId, "\r\n" + objective + "\r\n");
                }
            } catch (_err) {
                // graceful: never throw out of a cutscene callback.
            }
        });
    });
}

// ---------------------------------------------------------------------------
// simpleHash - deterministic hash of a string into a 32-bit unsigned integer.
//
// Exported (Task 13) so oracle-admin.ts's scenario-only "arealive" self-check
// can recompute a caller's own runSlug live, server-side, without needing to
// know the engine-generated entityId's hash ahead of time in a static
// scenario file - same "single source of truth" motivation as runEntryRoomId
// (D6 / validate-plan R2 LOW), just for the hash half of the derivation.
// ---------------------------------------------------------------------------

export function simpleHash(s: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = (Math.imul(h, 0x01000193)) >>> 0;
    }
    return h;
}

// A save may point into an authored area after its in-memory NPCs were
// lost on restart. Send that visitor back through their own safe door.
tapestry.events.on("player.login", function (evt: any): void {
    const id = evt.sourceEntityId;
    if (!id) { return; }
    const areaId = String(tapestry.world.getProperty(id, "oracle_active_run") || "").split("|")[0];
    if (!isPublicRun(areaId)) { return; }
    const current = String(tapestry.world.getEntityRoomId(id) || "");
    if (current.startsWith(RUN_NAMESPACE + ":" + areaId + "-")) {
        if (publicTemplate(areaId)) { return; }
        const home = String(tapestry.world.getProperty(id, "oracle_run_return") || "");
        if (!home || !tapestry.world.getRoomName(home) || !tapestry.world.teleportEntity(id, home)) { return; }
        tapestry.world.send(id, "The thread has reformed since your last visit. You are back at the door.\r\n");
        tapestry.world.sendRoomDescription(id);
    }
    teardownRun(id, areaId);
});
