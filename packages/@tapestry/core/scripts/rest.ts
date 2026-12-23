import * as tapestry from "@tapestry/engine";
tapestry.events.on('entity.rest_state.changed', function(evt) {
    var entityId = evt.data.entityId;
    var newState = evt.data.newState;
    var reason = evt.data.reason;

    if (newState === 'awake' && reason === 'combat') {
        tapestry.world.send(entityId,
            '<danger>You are attacked! You wake up!</danger>\r\n');
    }
});
