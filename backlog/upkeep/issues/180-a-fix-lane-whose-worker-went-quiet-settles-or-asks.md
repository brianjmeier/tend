# UPK-180 — A fix lane whose worker went quiet without reporting settles as pushed, or asks Brian once

ID: UPK-180
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-270 (reports 111 and 112, with R-271 merged in). On dev-brian, #4101's fix lane stayed "running": `bindings.fix` was bound to tidy-gecko (`sess-4325307d-3199`), and `sessions.fix` read `running: false, reported: false`. After brief 15 the worker pushed 8846264, and after brief 16 it concluded there was nothing to fix. It filed no report either time, and the station kept briefing the same session.

The daemon was not at fault. On alpha.174 tidy-gecko held active PRs grants, including `actions.prs.report` (grant record 417, minted 22:00:10Z), and its Pi started fresh at 21:50:53Z. Its own session file shows every "not exposed" sighting was at 20:13–20:22Z, on alpha.173. A compaction note carried that sighting forward, and the agent never listed its tools again.

Whatever the reason a worker doesn't report, the station should not sit forever behind a lane nobody will close. The engine (`lib/lanes/roster.ts`) settles a worker that stops without reporting only when it sees the running→idle transition on the roster. A brief that lands and finishes between two roster reads, or across a restart, leaves the lane bound `running` with an idle, unreported session. Nothing settles it, and nothing logged a session whose station has actions but whose listing has none.

## What

- PRs station (`stations/prs/store.ts`, `settleQuietFixers`, run at the end of each tick): a fix lane qualifies when it is bound `running`, its session is not running, has not reported, has no open question, is not parked, and has been quiet for `QUIET_FIXER_MS` (10 minutes). Then:
  - If the head moved past the briefed stamp to a commit made after the brief, it files `pushed` at the new head, on the worker's behalf, through the station's own mailbox (`io.fileReport`, the same path Brian's Push uses). The summary and why read "the worker didn't report; Tend saw the push". The lane completes, and self-review and CI carry on as after a reported push.
  - If the head didn't move, it files one question: "<worker> went quiet without reporting on #N at <head>: start a fresh fixer (press Fix), mark nothing owed (answer here), or park it." The PR shows "Asks you". The fix lane's `hasNoOpenQuestion` rule stops any further brief to that session until Brian answers. This also covers a worker that concluded `nothing` without filing it.
  - It never settles a running session. Each session, assignment and head is filed at most once.
- Daemon (`tools` procedure → `SessionHost.noteActionsListed`): when a session's station declares actions and the listing holds none of them, it warns once per session, at warn level, naming the session and the station.
- The station code calls no new daemon procedure or kit field, so it needs no feature detection.

Tests:

- `stations/prs/quiet-fixer.test.ts`: a quiet fixer within the bound stays bound; a fixer that pushed after its brief settles as pushed at the new head with the note, and self-review starts there; an unmoved head asks once, with no further briefs; a running fixer is never settled. A parked fixer is left alone (three existing `ticks.test.ts` tests).
- `apps/daemon/src/conversations/conversation-host-switch.test.ts`: the pin, a session moved Workers→PRs and switched to Pi, with no `movedFrom`, still lists `actions.prs.*`; the one-time warning fires once for a session that lists none of its station's actions, and never for one that lists them.

Not in scope: the agent trusting a stale compaction note. If it recurs, file it as a guidance item.

## Comments

- Landed in the commit that carries this ticket (fix(prs): a fix lane whose worker went quiet without reporting settles as pushed, or asks Brian once).
