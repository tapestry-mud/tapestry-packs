import * as tapestry from "@tapestry/engine";
// The effects a consumable can carry that happen at once and are gone: healing, and
// restoring the resource. An item names one in `effect_id` and says how much in
// `effect_data`:
//
//   effect_id: "core:instant-heal"      effect_data: { heal_hp: 25 }
//   effect_id: "core:instant-restore"   effect_data: { heal_resource: 30 }
//
// Core owns them, so a world needs no other pack for a healing draught to heal. This is
// the only place that applies them. @tapestry/survival used to; it no longer carries
// the code, so a world that loads both packs heals once.
//
// Neither effect looks at how the item was consumed: quaffed, eaten or read, it works.

// Each effect: the `effect_data` key that holds the amount, the vital it fills (as
// tapestry.stats.addVital names it, which is also its name on tapestry.stats.get), what
// the consumer is told when it restores something and when it restores nothing, and
// what to call the vital.
var INSTANT_EFFECTS = {
    'core:instant-heal': {
        amountKey: 'heal_hp',
        vital: 'hp',
        felt: 'You feel a warm surge of healing energy.',
        wasted: 'A warm surge passes through you and restores nothing.',
        unit: function() { return 'HP'; }
    },
    'core:instant-restore': {
        amountKey: 'heal_resource',
        vital: 'resource',
        felt: 'You feel your power restored.',
        wasted: 'A rush of power passes through you and restores nothing.',
        unit: function() { return tapestry.stats.getDisplayName('resource') || 'resource'; }
    }
};

// A whole number above zero, or 0. Values read off an event arrive CLR-wrapped and may
// be text, so this goes through Number() before any arithmetic.
function wholeAmount(value) {
    var amount = Math.floor(Number(value));
    return amount > 0 ? amount : 0;
}

function currentVital(entityId, vital) {
    var stats = tapestry.stats.get(entityId);
    return stats ? Number(stats[vital]) || 0 : 0;
}

// For an effect in the table above with an amount authored: { text: "restores 25 HP",
// key: "heal_hp" }, the words and the `effect_data` key they were read from. Else null.
// `effectData` is the [{ key, value }] list tapestry.inventory.identifyItem reports.
// Identify uses this so its report says what the draught does in the words the draught
// itself uses.
export function describeInstantEffect(effectId, effectData) {
    var effect = INSTANT_EFFECTS[effectId];
    if (!effect) { return null; }
    var amount = 0;
    (effectData || []).forEach(function(entry) {
        if (entry.key === effect.amountKey) { amount = wholeAmount(entry.value); }
    });
    if (amount <= 0) { return null; }
    return { text: 'restores ' + amount + ' ' + effect.unit(), key: effect.amountKey };
}

tapestry.events.on('item.consumed', function(evt) {
    var effect = INSTANT_EFFECTS[evt.data.effectId];
    var effectData = evt.data.effectData;
    if (!effect || !effectData) { return; }

    var amount = wholeAmount(effectData[effect.amountKey]);
    if (amount <= 0) { return; }

    // The engine caps a vital at its maximum, and something may refuse the change
    // altogether. Tell the consumer what actually went in, not what the item holds.
    var entityId = evt.data.entityId;
    var before = currentVital(entityId, effect.vital);
    tapestry.stats.addVital(entityId, effect.vital, amount);
    var restored = Math.max(0, currentVital(entityId, effect.vital) - before);

    var told = restored > 0 ? effect.felt : effect.wasted;
    tapestry.world.send(entityId, told + ' (+' + restored + ' ' + effect.unit() + ')\r\n');
});
