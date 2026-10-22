# UPK-40 — A slow Safety review arrives late instead of reading as "checker down", and quoted greps are allowed by rule

ID: UPK-40
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

R-90, from report 65: on the devbox a Worker subagent's read-only grep and a
local reseed each waited 300 s and came back `PERMISSION_CHECKER_UNAVAILABLE`
("tell the person the checker is down"). The reviewer was not down: its
verdicts arrived later and were thrown away with "No check … is waiting for a
verdict". The grep should never have needed a review.

- `CHECK_PATIENCE_MS` was enforced twice: the daemon gate's `withDeadline`
  mailed UNAVAILABLE at 300 s, and the Safety reviewer's own timer dropped the
  pending check at the same moment, so a late verdict threw and a late allow
  never became a late pass.
- `rules.ts` `segmentsOf` split on `|` without regard to quotes, so
  `grep -n "a\|b" f` became `grep -n "a\` and `b" f`, and the second piece
  matched no rule.
- The pending checks lived in the reviewer closure, so a Safety rebuild
  (`safety-gNcnQU` → `safety-Aj2q7S`) dropped the checks in flight.

## What

- `apps/daemon/src/permissions/call-gate.ts`: at `CHECK_PATIENCE_MS` the gate
  no longer gives up. It tells the session "The checker's review is backed up:
  … is still being reviewed and you will be told its verdict" and keeps
  listening. A later allow settles through the existing late-pass path
  (`LATE_PASS_MS`), a later deny is told as `PERMISSION_DENIED`. A checker
  that fails is still told as UNAVAILABLE.
- `examples/stations/brian/stations/safety/rules.ts`: shell text is split on
  `&& || ; | &` and newlines only outside single quotes, double quotes and
  backslash escapes. Where the splitter could read a quote that bash does not
  (an unclosed quote, a quote spanning a line break, which a `#` comment or a
  heredoc body can fake, or ANSI-C `$'…'`), it falls back to the old
  quote-blind split. Substitutions inside quotes still go to the reviewer
  (`UNSAFE`).
- `examples/stations/brian/stations/safety/reviewer.ts`, `station.ts`: the
  reviewer holds a check for `REVIEW_GIVE_UP_MS` (30 minutes) instead of the
  gate's patience, and keeps waiting checks in a `held` seam keyed by check
  id. `tend.station.ts` binds it to one map per daemon process
  (`processHeldChecks` in `files.ts`, on `globalThis` under
  `Symbol.for("tend.safety.held-checks")`), so the activation built after a
  rebuild resolves the promise the gate still awaits from the old one. A file
  under `seams.files` was the other option the spec named; it cannot wake the
  old activation's promise without polling, and stations run in the daemon's
  realm, so the process map is the smaller change.
- Not changed (spec d): which tools are allowed by rule, and the gate's
  per-session queue that a subagent shares with its parent.
- Against a daemon installed before this change the station calls nothing new:
  the old gate still says UNAVAILABLE at 300 s, and a late verdict now resolves
  quietly instead of throwing.

Tests: `call-gate.test.ts` (backed-up wording, late allow is a late pass, late
deny, same call waits on the same review, failure after patience is
unavailable); `rules.test.ts` (quoted separators, unquoted ones still split,
unclosed quote, quote across a line break, `$'…'`, substitution in quotes); `reviewer.test.ts` (verdict after the
patience is delivered; two reviewers sharing a store); `tend.station.test.ts`
(verdict after the patience answers the check; a check made before a rebuild is
answered through the rebuilt station; give-up at 30 minutes).

## Comments

- Landed in 3cf83ce (size: install). A follow-up commit makes the splitter
  fail closed on quotes spanning a line break and on `$'…'`, after a security
  review showed a `#` comment followed by a quoted line break hid a deleting
  command inside what read as one allowed `echo`.
