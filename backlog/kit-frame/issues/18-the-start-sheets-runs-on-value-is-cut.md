ID: FRAME-18
Status: in-review
Type: bug
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [The app drawn from the kit](../spec.md)

# The Start sheet's "Runs on" value is cut

**Why**: Seen on 0.1.9 on 27 November when starting a Tendy on dev-brian: the sheet's "Runs on" read "claude-code-dev-brian · Haiku 5.5 · effort preview unav…". Every action states its whole message, never cut.

**What**: The chosen program, model and effort show whole, wrapping onto a second line when they do not fit.

**How it is proved**: A shot of the Start sheet with the longest program name the fixtures hold, nothing ending in an ellipsis.

**Ref**: `apps/app/src/spawn/spawn.tsx`, `packages/kit` route picker.

## Comments

2026-11-28: the same cut in the conversation's composer on 0.1.10, where the program reads "claude-code-dev-brian…" in the column beside the board.

2026-11-28: built on brian/night-talk. One drawing, ChosenRoute in the route picker, draws the program, model and effort whole in the Start sheet and in the composer (column and talk panel); the words wrap onto a second line and the press grows with them. The seal bed measures the composer at 320 px on the longest program the fixtures name.

2026-11-28, review fixes: the press has no 320 px cap and stays on one line wherever its row has room (measured at 700 px in the seal bed); the route picker's rows and first run's program rows show their words whole too.
