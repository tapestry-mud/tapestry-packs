import * as tapestry from "@tapestry/engine";
import { describeInstantEffect } from "./consumable-effects.js";
// One place that turns an item report into lines. EXAMINE, COMPARE and identify all
// read reports from tapestry.inventory (examineItem, compareItems, identifyItem) and
// print through here, so the three can never tell a player different numbers.
//
// Every line is a whole statement that starts with its label: "Damage: 2d4+1
// (average 6)". Nothing is laid out in columns, so a screen reader that speaks one
// line at a time loses nothing, and a line copied to another player still makes sense.

// 6 stays "6". 3.5 stays "3.5".
export function formatNumber(value) {
    var rounded = Math.round(value * 10) / 10;
    return String(rounded);
}

function signed(value) {
    return (value >= 0 ? '+' : '') + value;
}

// "2d4+1 (average 6)"
function diceText(damage) {
    return damage.dice + ' (average ' + formatNumber(damage.average) + ')';
}

// The lines EXAMINE shows for any item: slot, weight, rarity, damage, modifiers.
// Rarity keeps its colour tag. Lines carry no indent and no line ending.
export function itemStatLines(item) {
    var lines = [];
    if (item.slotDisplay) { lines.push('Slot: ' + item.slotDisplay); }
    if (item.weight > 0) { lines.push('Weight: ' + item.weight); }
    if (item.rarity) {
        lines.push('Rarity: <item.' + item.rarity + '>' + item.rarity + '</item.' + item.rarity + '>');
    }
    if (item.damage) {
        lines.push('Damage: ' + diceText(item.damage));
        if (item.damage.type) { lines.push('Damage type: ' + item.damage.type); }
    }
    if (item.modifiers && item.modifiers.length > 0) {
        lines.push('Modifiers:');
        item.modifiers.forEach(function(m) {
            lines.push('  ' + signed(m.value) + ' ' + m.stat);
        });
    }
    return lines;
}

function whereText(location) {
    return location === 'equipped' ? 'worn' : 'carried';
}

// "2d6 (average 7) slash", or "none" for something that is not a weapon.
function damagePhrase(damage) {
    if (!damage) { return 'none'; }
    return diceText(damage) + (damage.type ? ' ' + damage.type : '');
}

// "First is 2 higher." / "Second is 2 higher." / the given words when they are level.
function verdict(difference, verb, level) {
    if (difference === 0) { return level; }
    var which = difference > 0 ? 'First' : 'Second';
    return which + ' ' + verb + ' ' + formatNumber(Math.abs(difference)) + ' higher.';
}

// A comparison from tapestry.inventory.compareItems, as lines. It states the numbers
// and which side each one favours. It never says which item is better: a blade that
// hits harder against a blade with more Luck is the player's call.
export function compareLines(comparison) {
    var first = comparison.first;
    var second = comparison.second;
    var lines = [];
    lines.push('First: ' + first.name + ', ' + whereText(first.location) + '.');
    lines.push('Second: ' + second.name + ', ' + whereText(second.location) + '.');

    var told = false;
    if (first.damage || second.damage) {
        var damageLine = 'Damage: first ' + damagePhrase(first.damage) + ', second ' + damagePhrase(second.damage) + '.';
        if (comparison.averageDifference !== null && comparison.averageDifference !== undefined) {
            damageLine += ' ' + verdict(comparison.averageDifference, 'averages', 'Both average the same.');
        }
        lines.push(damageLine);
        told = true;
    }

    (comparison.stats || []).forEach(function(stat) {
        lines.push(stat.stat + ': first ' + signed(stat.first) + ', second ' + signed(stat.second) + '. '
            + verdict(stat.difference, 'is', 'The same.'));
        told = true;
    });

    if (!told) {
        lines.push('Neither has damage or stat changes to compare.');
    }
    return lines;
}

// What identifying adds to the EXAMINE lines, from the `identified` block of
// tapestry.inventory.identifyItem. Authored lines are shown exactly as written.
export function identifiedLines(identified) {
    var lines = [];
    if (!identified) { return lines; }

    if (identified.hitBonus !== null && identified.hitBonus !== undefined) {
        lines.push('Hit bonus: ' + signed(identified.hitBonus));
    }
    if (identified.attackSpeed !== null && identified.attackSpeed !== undefined) {
        lines.push('Attack speed: ' + signed(identified.attackSpeed));
    }
    (identified.armor || []).forEach(function(entry) {
        lines.push('Armor against ' + entry.type + ': ' + signed(entry.value));
    });

    var hasCharges = identified.charges !== null && identified.charges !== undefined;
    var hasMax = identified.maxCharges !== null && identified.maxCharges !== undefined;
    if (hasCharges && hasMax) {
        lines.push('Charges: ' + identified.charges + ' of ' + identified.maxCharges);
    } else if (hasCharges) {
        lines.push('Charges: ' + identified.charges);
    } else if (hasMax) {
        lines.push('Charges: holds up to ' + identified.maxCharges);
    }

    if (identified.consumeMethod) { lines.push('Used by: ' + identified.consumeMethod); }
    // An effect core applies itself says what it does: "Effect: restores 25 HP". Any
    // other effect is named. Either way, each value its author gave it that the first
    // line did not already say gets a line of its own ("Effect proficiency: 10"), so
    // nothing authored is left out of the report.
    var effectData = identified.effectData || [];
    var plainEffect = identified.effectId ? describeInstantEffect(identified.effectId, effectData) : null;
    if (plainEffect) {
        lines.push('Effect: ' + plainEffect.text);
    } else if (identified.effectId) {
        var effectLine = 'Effect: ' + String(identified.effectId).split('_').join(' ');
        if (identified.effectDuration) { effectLine += ', lasting ' + identified.effectDuration + ' ticks'; }
        lines.push(effectLine);
    }
    effectData.forEach(function(entry) {
        if (plainEffect && entry.key === plainEffect.key) { return; }
        lines.push('Effect ' + String(entry.key).split('_').join(' ') + ': ' + entry.value);
    });

    (identified.notes || []).forEach(function(note) { lines.push(note); });
    return lines;
}

// The whole identify report as lines, the same whether a spell or a scroll asked.
export function identifyLines(report) {
    var lines = itemStatLines(report);
    var more = identifiedLines(report.identified);
    if (more.length === 0) {
        lines.push('Nothing more is hidden in it.');
        return lines;
    }
    return lines.concat(more);
}

// Prints lines inside the frame EXAMINE uses: a titled rule, two-space indent, a
// closing rule of the same width.
export function sendFramed(entityId, title, lines) {
    var out = '\r\n<highlight>--- ' + title + ' ---</highlight>\r\n';
    lines.forEach(function(line) { out += '  ' + line + '\r\n'; });
    out += '<highlight>---' + Array(title.length + 3).join('-') + '---</highlight>\r\n';
    tapestry.world.send(entityId, out);
}

// Identifies one carried or worn item for a player and prints the report. Returns
// false, having printed nothing, when the item is not on the player. Spells, scrolls
// and anything else that identifies call this, so the report is one report.
export function identifyFor(entityId, itemId) {
    var report = tapestry.inventory.identifyItem(entityId, itemId);
    if (!report) { return false; }
    sendFramed(entityId, 'Identify: ' + report.name, identifyLines(report));
    return true;
}
