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

// Quest.* owns state. This is only the spoken answer to an explicit request.
function journal(actor, view, message, status = 'ok') {
    if (!tapestry.gmcp?.supports(actor.entityId, 'Response')) { return; }
    tapestry.gmcp.send(actor.entityId, 'Response.Quests', {
        status, view, message: message.replace(/<[^>]+>/g, '')
    });
    tapestry.respond.suppress(actor.entityId);
}

function handleQuestList(actor) {
    var state = tapestry.quests.getState(actor.entityId);
    var active = (state && state.active) ? state.active : [];

    if (active.length === 0) {
        journal(actor, 'list', 'You have no active quests. Explore the world to find them.');
        actor.send('\r\nYou have no active quests. Explore the world to find them.\r\n');
        return;
    }

    // The main quest line leads, with its next unfinished step called out on top. The engine
    // says which quests are chapters of a line. An older engine does not, so fall back to type.
    const leads = q => q.chapter === undefined ? q.type === 'main' : q.chapter === true;
    const ordered = active.filter(leads).concat(active.filter(q => !leads(q)));
    const sections: any[] = ordered.map(q => ({ rows: questRows(q, actor.entityId, false) }));
    const main = leads(ordered[0]) ? ordered[0] : null;
    const next = main ? main.objectives.find(o => !o.complete) : null;
    if (next) {
        sections.unshift({ rows: [{ type: 'text', content: ' Next: ' + next.description, wrap: true }] });
    }
    const summary = ordered.map(q => {
        const step = q.objectives.find(o => !o.complete);
        return q.name + '. ' + (step?.description || q.stageDescription || '');
    });
    journal(actor, 'list', summary.join(' '));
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
        journal(actor, 'detail', 'No active quest matching "' + nameFragment + '".', 'error');
        actor.send('\r\nNo active quest matching "' + nameFragment + '".\r\n');
        return;
    }

    const rows = questRows(match, actor.entityId, true);
    const lines = [match.name + '. Stage ' + (match.stageIndex + 1) + ' of ' + match.stageCount + '.'];
    if (match.stageDescription && !match.objectives.some(o => o.description === match.stageDescription)) {
        lines.push(match.stageDescription);
    }
    for (const o of match.objectives) {
        lines.push((o.complete ? 'Done. ' : o.current + ' of ' + o.required + '. ') + o.description);
    }
    journal(actor, 'detail', lines.join(' '));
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
        journal(actor, 'abandon', 'No active quest matching "' + nameFragment + '".', 'error');
        actor.send('\r\nNo active quest matching "' + nameFragment + '".\r\n');
        return;
    }

    tapestry.quests.abandon(actor.entityId, match.questId);
    const remains = tapestry.quests.getState(actor.entityId)?.active.some(q => q.questId === match.questId);
    const message = (remains ? 'You cannot abandon "' : 'You abandon "') + match.name + '".';
    journal(actor, 'abandon', message, remains ? 'error' : 'ok');
    actor.send('\r\n' + message + '\r\n');
}
