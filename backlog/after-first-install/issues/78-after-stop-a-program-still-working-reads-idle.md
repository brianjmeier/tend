ID: AFTER-78
Status: done
Landed: a2d64abc47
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
2026-11-29: **Ruled (29 Nov)**: "stop should mean stop instantly." So Stop does not wait on the program: the turn ends for the person at once, and a program that has not ended is ended by Tend (its run is killed), never left working under a head that reads Idle. Nothing steered into the stopped turn runs afterwards by itself. To build after the canvas install, with a test on the daemon's bench for a program that ignores the abort, and a real run with Pi and Claude Code.
2026-11-29: being built on `brian/night-stopnow` from main, as decided in FD-R184. Not on main and in no install.
2026-11-29: the isolated review found two regressions, both from one cause (after a Stop every event of the run was dropped, so a compaction never cleared and an open ask was never taken back), and smaller things. A fixer has them on `brian/night-stopnow` (FD-R192). Then a real run with Pi and Claude Code, the whole suite, and main.
2026-11-29: whole suite green; real stops on Pi and Claude Code pass at the press; the kill at 5 s and the relaunch get a second real round with a command that runs (FD-R201). Rebased onto main.
2026-11-29: second real round. Three of five stops on a real Claude Code acted about 20 s late (20.2, 20.5, 20.5 s); the cause is being found on the branch before it lands (FD-R203). A helper the program started was stopped by the program and drew nothing after "Stopped.".
2026-11-30: the 20 seconds are found: the browser held the call, not the daemon. A page in a browser reaches the daemon over HTTP/1.1, the browser allows six open requests to a host, and the page keeps several open (two streams, a 25-second poll, one line per Tendy talked to in the last five minutes); with two or three Tendies the Stop waited for the poll to end. The installed app and the phone never had it: the shell opens one connection per call. Fixed on the lane for the dev page (its calls ride the dev server's own socket); six real stops on Claude Code then read "Stopped." in 90 to 109 ms. Still open before the lane lands: its compose tests took 503 s where main's take 65 s, and the rebase onto tonight's main; a joiner is on both. Not in the 0.1.20 install.
2026-11-30, 01:05: the lane is on main's head (28 commits). Its 503-second compose tests were not its own: its old base was as slow, and main's later work on the linked-pair and tunnel tests (a clock the test controls) brought the file to 67 s, none over 2 s. One fix came with the rebase: a message queued before a Stop read "stopped" at once and now reads "stopping" while the run winds down. The whole suite is running; green, it goes to main and into the night's second install (FD-R212).
2026-11-30, 01:21: on main at `a2d64abc47`, after a whole suite green on main's head (daemon 2935, shared 3902, app 2720, the tracer's six parts, the seal bed). Not yet installed: it goes out with the night's second install. Not proved on the page: the 5-second kill of a program that ignores the Stop.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: a2d64abc47.
