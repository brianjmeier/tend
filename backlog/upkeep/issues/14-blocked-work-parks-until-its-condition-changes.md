# UPK-14 — A Worker blocked on something outside its reach parks its assignment until a condition the station can check

ID: UPK-14
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Backlog re-sent an unchanged spec whose only finding was an unmerged PR
(R-45, R-44), PRs re-briefed a fix at the same head after a "no database"
failure (R-48), and one session got identical fix briefs 17 to 33 (R-34).
Backlog settled `failed` as a failed outcome with the assignment reserved, so
the next tick re-briefed; PRs mapped `failed` to `noted`, and the quiet turn
end that followed was a strike that woke the fixer again. Nothing recorded
what the work waited on. Brian ruled on 2026-10-22: park on a condition the
station can check and brief again only when it changes.

## What

- Report kind `blocked` with `reason` and `waitsOn`
  (`{kind: "pr-merged", pr}` or `{kind: "lease-ready", requestId}`), from
  Backlog's spec and start lanes and PRs' fix lane.
- It settles as lane outcome `parked`: `memory.parked = {lane, assignmentId,
  waitsOn, stamp, reason, met, pressed}`. The assignment stays reserved and no
  failure is counted; orphan release leaves a parked lane alone.
- `lib/lanes/parking.ts` owns the condition words and helpers. The lane store
  takes required `conditions.isMet(waitsOn)` and checks each parked subject
  every pass. The `isNotParked(lane)` rule holds the lane until the condition
  is met, the stamp changes or a person presses; a press the work had is
  re-armed when the condition is met.
- PRs reads merges from its own facts, Backlog from PRs' published open
  list (both: left the open list after it was seen open); both read
  `lease-ready` from the request's answer.
- The next brief opens with what changed (`What changed: #212 is merged or
  closed.`); the row reads `waiting on #212 to merge` / `waiting for its
  database`. The fix, spec and build briefs say to file `blocked`.

## Comments

- Built test first: `stations/backlog/backlog.test.ts` (parks on #212; one
  brief once it merges; a press briefs again) and `stations/prs/ticks.test.ts`
  (lease-ready and pr-merged park a fixer at the same head).
- shortcut: the seen-open set lives in memory, so a PR that merges while the
  daemon is down waits for a person's press.
- Landed in the commit that carries this ticket.
