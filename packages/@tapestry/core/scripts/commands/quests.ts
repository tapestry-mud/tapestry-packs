import * as tapestry from "@tapestry/engine";

tapestry.commands.register({
    name: 'quests',
    aliases: ['journal'],
    roles: ['player'],
    args: {
        subcommand: { type: 'keyword', required: false },
        target: { type: 'text', required: false }
    },
    handler: function(actor, resolved) {
        var sub = resolved.subcommand ? resolved.subcommand.toLowerCase() : null;
        var target = resolved.target || null;

        if (sub === 'abandon' && target) {
            handleQuestAbandon(actor, target);
        } else if (sub && target) {
            handleQuestDetail(actor, sub + ' ' + target);
        } else if (sub) {
            handleQuestDetail(actor, sub);
        } else {
            handleQuestList(actor);
        }
    }
});

function handleQuestList(actor) {
    var state = tapestry.quests.getState(actor.entityId);
    var active = (state && state.active) ? state.active : [];

    if (active.length === 0) {
        actor.send('\r\nYou have no active quests. Explore the world to find them.\r\n');
        return;
    }

    const sections = active.map(q => ({ rows: questRows(q, actor.entityId, false) }));
    actor.send('\r\n' + tapestry.ui.panel({ forEntity: actor.entityId, sections }) + '\r\n');
}

function questRows(q, id, detail) {
    const width = Math.min(80, tapestry.ui.width(id) || 80);
    const rows: any[] = [];
    function text(value) {
        for (const line of value.split(/\r?\n/)) {
            if (line.trim()) rows.push({ type: 'text', content: ' ' + line, wrap: true });
        }
    }
    const title = q.name + '  (' + (q.type || 'side') + ')';
    if (title.length <= width - 4) rows.push({ type: 'title', left: title });
    else text(title);
    if (detail) text('Stage ' + (q.stageIndex + 1) + ' of ' + q.stageCount);
    if (q.stageDescription && !q.objectives.some(o => o.description === q.stageDescription)) {
        text(q.stageDescription);
    }
    for (const obj of q.objectives) {
        const progress = obj.complete ? '[done]' : '[' + obj.current + '/' + obj.required + ']';
        text(progress + ' ' + obj.description);
        if (!obj.complete && obj.required > 1) {
            rows.push({ type: 'cell', cells: [
                { content: ' ', width: 1 },
                { type: 'progress', value: obj.current, max: obj.required, width: Math.min(28, width - 4) }
            ] });
        }
    }
    return rows;
}

function handleQuestDetail(actor, nameFragment) {
    var state = tapestry.quests.getState(actor.entityId);
    var active = (state && state.active) ? state.active : [];

    var lower = nameFragment.toLowerCase();
    var match = active.find(function(q) {
        return q.name.toLowerCase().indexOf(lower) !== -1 ||
               q.questId.toLowerCase().indexOf(lower) !== -1;
    });

    if (!match) {
        actor.send('\r\nNo active quest matching "' + nameFragment + '".\r\n');
        return;
    }

    const rows = questRows(match, actor.entityId, true);
    var output = tapestry.ui.panel({ forEntity: actor.entityId, sections: [{ rows }] });
    actor.send('\r\n' + output + '\r\n');
}

function handleQuestAbandon(actor, nameFragment) {
    var state = tapestry.quests.getState(actor.entityId);
    var active = (state && state.active) ? state.active : [];

    var lower = nameFragment.toLowerCase();
    var match = active.find(function(q) {
        return q.name.toLowerCase().indexOf(lower) !== -1 ||
               q.questId.toLowerCase().indexOf(lower) !== -1;
    });

    if (!match) {
        actor.send('\r\nNo active quest matching "' + nameFragment + '".\r\n');
        return;
    }

    tapestry.quests.abandon(actor.entityId, match.questId);
    actor.send('\r\nYou abandon "' + match.name + '".\r\n');
}
