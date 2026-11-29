ID: AFTER-78
Status: needs-info
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# After Stop, a program that is still working reads Idle

**Why**: Stop sends the program an abort, waits 5 seconds, then writes "Stopped." and records the Tendy as idle. A program that has not ended by then is still working under a head that reads "Idle". The fifth look by eye saw it with the stand-in program, which never ends a running command or its own queue on an abort, and so seemed to carry on after Stop. Read in the code, Tend itself starts nothing after Stop: words still in its queue go back to the person's box, and a turn the program starts on its own is stopped at once. Whether a real program can outlast the 5 seconds is not known.

**What**: A real run decides. With Pi and with Claude Code: stop a Tendy in the middle of a long command and see that the turn ends within 5 seconds and nothing runs until the person sends. With Pi, messages steered into the stopped turn belong to Pi: see whether they run by themselves, or are added to the person's next message. If a real program does outlast the stop, Brian picks: Tend clears the program's queue on Stop; Tend holds mid-turn words itself instead of steering them; or they ride the next turn and the head says the program is still stopping until it has ended.

**How it is proved**: The real run's notes on this ticket; if something is built, a test on the daemon's bench with a program that ends late.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-stopq-REPORT.md`; `/Users/brianmeier/dev/tend-worktrees/next-line-LOOK5-REPORT.md`, finding 7; `apps/daemon/src/turns/index.ts`. The stand-ins (`packages/programs/src/pi/stand-in.ts` and the looks' own copy) should end their run on an abort, so the next look does not report this again.

## Comments
2026-11-29: filed from the fifth look by eye and the reading that followed. Nothing was changed in Tend.
