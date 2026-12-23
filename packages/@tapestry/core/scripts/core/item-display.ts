import * as tapestry from "@tapestry/engine";

export function itemDisplay(name, rarityKey, essenceKey) {
    var rarity = tapestry.rarity.formatInline(rarityKey);
    var glyph = tapestry.essence.format(essenceKey);
    return (rarity ? rarity + ' ' : '') + name + (glyph ? ' ' + glyph : '');
}
