import * as tapestry from "@tapestry/engine";

// The first visitor owns neither the encounter nor its lifetime.
const live = new Map<string, { templateId: string; ready: boolean; cleared: boolean; support: Map<string, string> }>();
export function isPublicRun(id: string): boolean {
    return id.startsWith("oracle-run-public-");
}
export function publicTemplate(id: string): string | undefined {
    return live.get(id)?.templateId;
}
export function publicVisitors(areaId: string): string[] {
    const prefix = "oracle-run:" + areaId + "-";
    return tapestry.world.getOnlinePlayers().map(p => String(p.id)).filter(id =>
        String(tapestry.world.getEntityRoomId(id) || "").startsWith(prefix));
}
export function publicAdmission(id: string): "create" | "join" | "wait" | "reset" | "forming" {
    const state = live.get(id);
    if (state && !state.ready) { return "forming"; }
    if (state && !state.cleared) { return "join"; }
    if (!state && !(tapestry as any).area.get(id)) { return "create"; }
    // A reboot can leave authored rooms without their live NPCs.
    return publicVisitors(id).length ? "wait" : "reset";
}
export function openPublicRun(id: string, templateId: string): void {
    live.set(id, { templateId, ready: false, cleared: false, support: new Map() });
}
export function markPublicReady(id: string): void {
    const state = live.get(id);
    if (state) { state.ready = true; }
}
export function finishPublicRun(id: string): boolean {
    const state = live.get(id);
    if (!state || state.cleared) { return false; }
    state.cleared = true;
    return true;
}

// Packs can credit a remote participant who stays at their station.
export function creditPublicSupport(areaId: string, playerId: string, roomId: string): boolean {
    const run = live.get(areaId);
    if (!run || run.cleared || !roomId.startsWith("oracle-run:" + areaId + "-") ||
        tapestry.world.getEntityRoomId(playerId) !== roomId) { return false; }
    run.support.set(playerId, roomId);
    return true;
}
export function supportedFrom(areaId: string, playerId: string, roomId: string): boolean {
    return live.get(areaId)?.support.get(playerId) === roomId;
}
