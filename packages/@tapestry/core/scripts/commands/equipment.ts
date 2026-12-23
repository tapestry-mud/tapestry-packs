import * as tapestry from "@tapestry/engine";
import { itemDisplay } from "../core/item-display.js";

tapestry.commands.register({
    name: 'equipment',
    aliases: ['eq'],
    roles: ['player'],
    args: {},
    handler: function(actor, resolved) {
        var slots = tapestry.equipment.getSlots(actor.entityId);
        var emptyText = tapestry.equipment.getEmptyText();
        var contentRows: any[] = [{ type: 'empty' }];

        if (!slots || slots.length === 0) {
            contentRows.push({ type: 'text', content: '  You are wearing nothing.' });
        } else {
            var maxSlotNameLen = slots.reduce(function(max, s) {
                return Math.max(max, s.slotDisplay.length);
            }, 0);
            var slotCellWidth = maxSlotNameLen + 4;

            slots.forEach(function(s) {
                var itemContent;
                if (s.empty) {
                    itemContent = '<subtle>' + emptyText + '</subtle>';
                } else {
                    itemContent = itemDisplay(s.itemName, s.rarityKey, s.essenceKey);
                }

                contentRows.push({
                    type: 'cell',
                    cells: [
                        { content: '[' + s.slotDisplay + ']', width: slotCellWidth, align: 'right' },
                        { content: ' ' + itemContent, width: 'fill' }
                    ]
                });
            });
        }

        contentRows.push({ type: 'empty' });
        var output = tapestry.ui.panel({
            sections: [
                { rows: [{ type: 'title', left: 'Equipment' }] },
                { separatorAbove: 'minor', rows: contentRows }
            ]
        });
        actor.send('\r\n' + output + '\r\n');
    }
});
