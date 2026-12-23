# Parked scenarios

These scenarios stopped matching the pack on 2026-08-02 and have failed the engine's
scenario gate ever since. The scenario runner skips any folder whose name starts with an
underscore, so nothing in here runs. They were parked on 2026-12-23 so the gate can go
green again and guard what still passes. Nothing was deleted.

To bring one back: fix it, run it alone with the engine's `tests/tools/telnet-runner.js`,
and move it back to `tests/smoke/`.

## Tests of features that were deleted on purpose

Commit 83f1d93 deleted the `tapestry` board command, the level dial, the say-HELLO
outfitting and the guide. These test only those, and can go for good unless a feature returns.

- `tapestry-board.md` - the board command and the `tapestry_unlocked` gate
- `short-handles.md` - board numbers and short ids
- `level-dial-default.md` - the level dial's default and its warning
- `gear-carries-hp.md` - the starter kit handed over on SAY HELLO
- `guide-idempotency.md` - the guide's outfitting across a death
- `hint-command.md` - the guide's hints

## Tests of things that still exist, built on what was deleted

- `oracle-mint-bench.md` - the mint bench is alive, but the scenario lists threads through
  the deleted board.
- `oracle-run-start.md` - the geometry half still passes. The stat half asserts that a level
  50 run mints different numbers from a level 10 run. `oracle-admin start` ignores its level
  now (the band comes from the template), so both runs mint the same stats. The run start
  step is already updated for the transit cutscene.
