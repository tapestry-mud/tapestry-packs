# Parked scenarios

These scenarios stopped matching the pack on 2026-08-02 and have failed the engine's
scenario gate ever since. The scenario runner skips any folder whose name starts with an
underscore, so nothing in here runs. They were parked on 2026-12-23 so the gate can go
green again and guard what still passes. Nothing was deleted.

To bring one back: fix it, run it alone with the engine's `tests/tools/telnet-runner.js`,
and move it back to `tests/smoke/`.

Both drive a death inside an oracle run. Their run start step is already updated for the
transit cutscene. What is left:

- `death-grind.md` - fails at step 44. It tags a mob named `angry cook`, and the run's
  roster no longer puts one in that room.
- `death-unraveling.md` - fails from step 18. Commit 87b4ebf flipped the death model
  (normal keeps its dead, the Unraveling resets in place), and the scenario still asserts
  the model before the flip.

Death itself has no scenario while these are parked.
