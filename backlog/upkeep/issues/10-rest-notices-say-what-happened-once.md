# UPK-10 — Rest notices say finished only for a report, interrupted for a restart, and never repeat or claim a running Worker left

ID: UPK-10
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

A supervisor coordinating many background Workers got wrong rest notices
(R-22, R-25): a progress ping ("CI is still running, the watcher will notify
me") mailed as finished; a Worker interrupted by a daemon restart read "came to
rest without reporting"; a Worker missing from Workers' own session list read
"left this station" while it was still running; and each rest cycle mailed
again under the current title with nothing new.

## What

Station only (`examples/stations/brian/lib/`):

- `worker-diagnostics.ts` owns `CONTINUE_INSTRUCTION` and
  `interruptedByRestart`: the newest user item since the last agent item is
  the daemon's continuation. `scanRests` then records the stop `interrupted`,
  mailed as "was interrupted by a daemon restart and has not resumed; send it
  mail to continue it", never as a failure; a claim recovered after a restart
  keeps it.
- `completionMailBody` says "finished" only for a reported claim; an
  unreported rest with a last message reads "came to rest. Its last message:".
- `stopOf` counts a session missing from Workers' list as `left` only when the
  entry is archived or `sessions.messages` answers session-not-found
  (pre-resolved in `scanRests`). The roster's `departed` flag is not used: the
  projection sets it from the same missing-from-the-list signal.
- The roster entry keeps `restNotifiedMessage`, a hash of the stop and last
  message, stamped when a rest is mailed or reported. A later claim with the
  same hash is stamped `completionMailedAt` without sending.

`conversation-host.ts` exports its `CONTINUE_INSTRUCTION` so a test pins the
two together; no daemon behaviour changes.

Tests: `lib/supervisor-mail.test.ts`.

## Comments

Fixed in tend (station code; reload). Commit named in the landed call.
