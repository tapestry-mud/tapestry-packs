import * as tapestry from "@tapestry/engine";
import { itemDisplay } from "../core/item-display.js";

tapestry.commands.register({
    name: 'inventory',
    aliases: ['i'],
    roles: ['player'],
    args: {},
    priority: 0,
    handler: function(actor, resolved) {
        var stacks = tapestry.stacking.getStacks(actor.entityId);
        var contentRows: any[] = [{ type: 'empty' }];

        if (!stacks || stacks.length === 0) {
            contentRows.push({ type: 'text', content: '  You are carrying nothing.' });
        } else {
            stacks.forEach(function(stack) {
                var line = itemDisplay(stack.name, stack.rarityKey, stack.essenceKey);
                if (stack.quantity > 1) { line += ' (x' + stack.quantity + ')'; }
                contentRows.push({ type: 'text', content: '  ' + line });
            });
        }

        contentRows.push({ type: 'empty' });
        var gold = tapestry.currency.getGold(actor.entityId);
        contentRows.push({ type: 'text', content: '  Gold: ' + gold });

        var totalCount = stacks
            ? stacks.reduce(function(sum, s) { return sum + s.quantity; }, 0)
            : 0;

        var output = tapestry.ui.panel({
            sections: [
                { rows: [{ type: 'title', left: 'Inventory', right: totalCount + ' item(s)' }] },
                { separatorAbove: 'minor', rows: contentRows }
            ]
        });
        actor.send('\r\n' + output + '\r\n');
    }
});
