# UPK-50 — A reviewer the daemon stopped (restart, rest, memory stop) is revived or replaced at once, not reported as "could not run"

ID: UPK-50
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-106 (report 31): after the devbox daemon restarted, sleek-kite's reviewer
read status `failed`, though its own last turn ended normally. Safety's
`failureOf` counted any `failed` status as a failed turn, so the next reviewed
call (a Slack post Brian had authorized) was refused as
PERMISSION_CHECKER_UNAVAILABLE "its last turn ended in an error". The reviewer
was deleted and a restart wait was set. Every daemon restart would do this to
every session with a reviewer.

## What

- The distinguishing field already reaches the station: the session's `alive`.
  A reviewer the daemon stopped is not alive. `failureOf` counts `failed` only
  while the reviewer is alive (its own turn errored). A program that exited
  non-zero while a turn ran (`turnEnd` exited, code ≠ 0) still counts. A daemon
  stop records `interrupted`, never `exited`.
- A stopped reviewer is kept. The caller's next check revives it and sends that
  check together with every check still held for it. If revive fails, a fresh
  reviewer starts with those checks and the old one is deleted. Nothing is
  refused, no restart wait is set.
- Each held check keeps its words. Reconcile (each check and the 30 s loop)
  revives a stopped reviewer that still holds checks and re-sends them, so they
  do not wait until the 30-minute deadline.
- A real failure keeps R-99's behaviour.
- Size: reload. No daemon change.

## Comments

- Landed with the commit "fix(safety): a reviewer the daemon stopped is revived
  and re-asked, not reported as could not run" (size: reload).
