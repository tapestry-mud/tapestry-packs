import * as tapestry from "@tapestry/engine";

tapestry.commands.register({
    name: 'read',
    reportsSuccess: true,
    roles: ['player'],
    args: {
        item: { type: 'findable', required: true }
    },
    handler: function(actor, resolved) {
        var item = resolved.item;

        var tags = tapestry.world.getEntityTags(item.id);
        if (!tags || tags.indexOf('readable') === -1) {
            actor.send("There's nothing written on that.\r\n");
            return;
        }

        var text = tapestry.world.getProperty(item.id, 'text');
        if (text) {
            if (tags.includes('framed_read')) {
                showNotice(actor, String(text));
            } else {
                actor.send(text + '\r\n');
            }
            tapestry.events.publish("item.read", { playerId: actor.entityId, itemId: item.id });
        } else {
            actor.send('There is nothing written there.\r\n');
        }

        // A skill book confers a capability when read (spec 9.4). The grant runs
        // BEFORE the consume block below, so a book whose ability is unknown or
        // already learned is never destroyed for nothing.
        var grantsAbility = tapestry.world.getProperty(item.id, 'grants_ability');
        if (grantsAbility) {
            var abilityId = String(grantsAbility).toLowerCase();
            var def = tapestry.abilities.getDefinition(abilityId);
            if (!def) {
                actor.send('The instructions here describe something you cannot make sense of.\r\n');
                return;
            }
            if (tapestry.world.getProperty(item.id, "field_study")) {
                return studyManual(actor, item, abilityId);
            }
            var existing = tapestry.abilities.getProficiency(actor.entityId, abilityId);
            if (existing !== null && existing !== undefined) {
                actor.send('You already know ' + def.name + '. The pages tell you nothing new.\r\n');
                return;
            }
            var startingProficiency = tapestry.world.getProperty(item.id, 'grants_proficiency') || 25;
            tapestry.abilities.learn(actor.entityId, abilityId, { proficiency: startingProficiency });
            actor.send('You work through it twice, and the second time your body already knows.\r\n');
            actor.send('You have learned ' + def.name + '.\r\n');
        }

        var consumeMethod = tapestry.world.getProperty(item.id, 'consume_method');
        if (consumeMethod === 'read' && tags.indexOf('consumable') !== -1) {
            var charges = tapestry.world.getProperty(item.id, 'charges');
            var result = tapestry.consumables.consume(actor.entityId, item.id);
            if (!result?.success) { return; }
            actor.sendToRoom(actor.name + ' reads ' + item.name + '.\r\n');
            if (charges && charges > 1) {
                actor.send('The book creaks softly as a few pages loosen and drift free.\r\n');
            } else {
                actor.send('The book falls apart in your hands, its pages scattering into faded scraps.\r\n');
            }
            return true;
        }
        return Boolean(text || grantsAbility);
    }
});

// Use the same text for narrow terminals and speech. Never clip a command.
function showNotice(actor, text) {
    const width = Math.min(tapestry.ui.width(actor.entityId) || 80, 80);
    const plain = text.replace(/<[^>]+>/g, '');
    if (plain.split(/\r?\n/).some(line => line.length + 6 > width)) {
        actor.send(text + '\r\n');
        return;
    }
    const sections = text.split(/\r?\n\r?\n/).map(paragraph => ({
        separatorAbove: 'minor',
        rows: paragraph.split(/\r?\n/).map(line => ({ type: 'text', content: '  ' + line }))
    }));
    const panel = tapestry.ui.panel({ forEntity: actor.entityId, width, sections });
    tapestry.world.sendVisual(actor.entityId, '\r\n' + panel + '\r\n');
    if (!tapestry.gmcp.supports(actor.entityId, 'Response')) { return; }
    tapestry.gmcp.send(actor.entityId, 'Response.Feedback', {
        status: 'ok', type: 'info', category: 'general', message: plain
    });
}

// Opt-in manuals share one proficiency with combat. Ordinary books retain
// their authored fixed starting value and existing trainer progression.
function studyManual(actor, item, abilityId) {
    const reader = actor.entityId;
    const prop = key => tapestry.world.getProperty(item.id, key);
    const bonus = prop("study_bonus_skill");
    const skills = bonus && bonus !== abilityId ? [abilityId, String(bonus)] : [abilityId];
    const wisdom = Number(tapestry.stats.get(reader)?.wisdom || 0);
    const insight = Math.floor(Math.max(0, Math.min(25, wisdom)) / 5);
    const lessons = [];
    for (const skill of skills) {
        const def = tapestry.abilities.getDefinition(skill);
        if (!def) {
            actor.send("Part of this lesson is unreadable. You keep the book.\r\n");
            return;
        }
        const before = tapestry.abilities.getProficiency(reader, skill);
        const first = before == null;
        const base = first ? (skill === abilityId ? Number(prop("grants_proficiency")) : 25)
                           : Number(prop("study_gain"));
        if (!(base > 0) || before >= 100) { continue; }
        const after = Math.min(100, (before || 0) + base + insight + Math.floor(Math.random() * 5));
        lessons.push({ skill, name: def.name, first, before, after });
    }
    if (!lessons.length) {
        actor.send("You already know everything these pages can teach. You keep the book.\r\n");
        return;
    }
    // READ also resolves items on the ground. Require a successful inventory
    // consumption before applying a lesson so a single copy cannot be shared twice.
    const result = tapestry.consumables.consume(reader, item.id);
    if (!result?.success) {
        actor.send("You need a usable copy in your inventory. Pick it up first.\r\n");
        return;
    }
    for (const lesson of lessons) {
        if (lesson.first) {
            tapestry.abilities.learn(reader, lesson.skill, { proficiency: lesson.after });
        } else {
            tapestry.abilities.setProficiency(reader, lesson.skill, lesson.after);
        }
        tapestry.training.setCap(reader, lesson.skill, "master");
        actor.send(lesson.first
            ? "You have learned " + lesson.name + " at " + lesson.after + "%.\r\n"
            : lesson.name + " improves from " + lesson.before + "% to " + lesson.after + "%.\r\n");
    }
    actor.send("The binding gives way. You can keep improving through use.\r\n");
    actor.sendToRoom(actor.name + " studies " + item.name + " until the binding gives way.\r\n");
    return true;
}
