import * as tapestry from "@tapestry/engine";

for (const name of ["autoloot", "autosac"]) {
    tapestry.commands.register({
        name,
        roles: ["player"],
        args: { setting: { type: "keyword", required: false } },
        handler: function (actor, resolved) {
            const setting = String(resolved.setting || "").toLowerCase();
            if (setting && setting !== "on" && setting !== "off") {
                actor.send("Use " + name + " on or " + name + " off.\r\n");
                return;
            }
            const on = setting ? setting === "on" : tapestry.world.getProperty(actor.entityId, name) !== true;
            tapestry.world.setProperty(actor.entityId, name, on);
            const hint = name === "autoloot" ? "Take loot from solo kills." : "Sacrifice empty solo kills for gold.";
            actor.send(name.toUpperCase() + (on ? " on. " + hint + " Shared fights stay manual." : " off.") + "\r\n");
        }
    });
}
