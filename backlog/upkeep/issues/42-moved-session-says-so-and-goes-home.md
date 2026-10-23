# UPK-42 — A session moved off a spent program says so wherever peers look, and a released one goes home at the reset

ID: UPK-42
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

R-92: rustic-mink, windy-puffin and lucky-finch hit the Claude Code five-hour
limit (23:13–23:39 UTC). Tend moved each to the pi rung correctly, but the
lead's status board and Brian read them as "paused until 00:00". The last
agent row still said "You've hit your session limit". `tend sessions` and
sessions.peers showed only the model, nothing about a move. rustic-mink was
released while idle on pi, so nothing brought it back at 00:00. Background
subagents it had started on Claude Code had died with the move.

- `handOffOnLimit` recorded the move only as `run.fallbackFrom` and a note row
  in memory. A settle's history re-read (`reconcile`) rebuilt the rows from
  the program, so the note vanished and the refusal read last.
- No summary or peer view carried `fallbackFrom`.
- `armReturn` needs a running entry, so a session released on the fallback went
  home only on its next revive (`homeDueOf`).

## What

- `packages/protocol`: `MovedFor { from, until }` on the conversation summary,
  decoded by the daemon channel client and the renderer's board stream.
  `movedLineOf` says "on Pi until 00:00, then back to Claude Code" (UTC clock).
- `state-document.ts` `glanceSummaryOf(run)`: one projection used by the board
  snapshot (`tend sessions`, renderer session rows), station props and
  sessions.peers. From `run.fallbackFrom` it adds `movedFor` and makes the
  glance `statusLine` the move line. It is derived, never stored, so it is gone
  the moment the session goes home. `tend sessions` lists `movedFor` and
  `statusLine` for a moved session.
- `conversation-host.ts`: after a move stands, the last row is
  "Moved to Pi (model) until 00:00 UTC; carrying on." The note is pinned on the
  running entry and put back at its place on every re-read, so no refusal or
  re-read drops it. When the source had background tasks running, the note adds
  "Background work started before the move ended with it; start it again if you
  need it."
- A session released idle on a fallback arms a timer for its return due time
  (and boot re-arms it for released sessions). At the reset, if it left work
  pending, it is revived, goes home through the existing `homeDueOf` path, and
  is told once: "Claude Code is back; you are on it again. Resume what you were
  doing."
- Pending rule: the run records no plan, todo or stated intent, so the spec's
  fallback applies. A session counts as pending when its `lastActiveAt` is no
  earlier than one hour before `resetsAt`. A session last at work earlier stays
  released until its next revive, which still goes home as before.

Tests (`conversation-host.test.ts`, fake clock and agents): movedFor and the
glance line in the board snapshot and sessions.peers, gone after the return;
the move note is the last row; a session released within the hour before the
reset is revived at home and told once; a session last active three hours
before stays released and its later revive goes home without the return words.

## Comments

- Landed with the commit "fix(conversations): a session moved off a spent
  program says so, and a released one goes home at the reset" (size: install).
