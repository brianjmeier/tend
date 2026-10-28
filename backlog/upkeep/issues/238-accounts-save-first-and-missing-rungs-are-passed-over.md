# UPK-238 — An account is saved before Tend remembers it, a rung naming a missing account is passed over, and a start the agent settings refuse waits for them to change

ID: UPK-238
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-343. On dev-brian, Backlog's spec-review starts for THE-6593 and THE-6591 each failed 5+ times from 21:07Z with 'No Claude Code account is named "personal" on this machine', and the station kept retrying. Brian had added "personal" at ~19:10Z while the devbox daemon was saturated. At ~20:00Z `accounts.add` answered "already exists", yet `accounts-v1.json` never held it, and the next restart lost it. `add` put the account in memory before it wrote the registry, so a write that never finished left an account only memory knew. The workers ladder (claude work → claude personal → pi tend-base → pi tend-backup) then moved past the signed-out "work" onto "personal", where the spawn threw on the overlay. Backlog's start loop retried that same failure up its ladder ("Try again") forever.

## What

- `conversations/agent-accounts.ts`: every registry change writes `accounts-v1.json` first, through an injected `writeRegistry` (the daemon passes the atomic tmp + rename `writeOwnerFile`), and only then updates memory. A failed write answers its failure, leaves memory as it was, and removes the half-made home folder of an add. At open, each home folder under `accounts/<program>/<name>` with no record is reported once: "account folder without a record: <program>/<name>; re-add it". New `has(program, account)` and `revision()`, which moves on each add and remove that lands.
- `conversations/conversation-host.ts`: the routing ledger counts a rung whose account is not on this machine as spent with no reset, so the ladder moves to the next rung, and a spawn asked straight onto a missing account lands on the first rung that can serve. Spawn throws on a missing account only when no rung can serve.
- New station frame `ladder-names-missing-account` ("Account missing", not a failure, last in frame order), set by `withLadderCrossings` from `servingMissingOf` (`conversations/agent-policy.ts`). It names the ladder, the station, the missing rungs and the fix, and clears once the account exists. It is recomputed on every reconcile, every `agents.configure`, and every account add or remove through the settings.
- `StationProps.accountsRevision` (optional, new daemon field).
- Stations (`examples/stations/brian/lib/lanes/store.ts`, shared by Backlog and PRs): a start refused for the agent configuration (a missing account, a fence crossing, a program not installed) is tried once and handed on once. It is not retried until `agentConfigurationOf(ctx)` changes, which happens when the serving ladder or `accountsRevision` changes. On a daemon without `accountsRevision` the refusal climbs the ladder as before.

Tests: `agent-accounts.test.ts` (an add whose write fails answers the failure and the next add is not a duplicate; a remove whose write fails keeps the account; the revision; the orphaned folder report). `conversation-host-usage-limit.test.ts` (rung 1 spent, rung 2 missing, the spawn lands on rung 3; a spawn asked onto a missing account). `ladder-crossings.test.ts` (the frame, and it clearing on add). `lib/lanes/store.test.ts` (one try, one hand-on, a retry only after a configuration change; a fence crossing and a missing program too; today's ladder on a daemon without the field). `lib/agent-configuration.test.ts`.

## Comments

- Fixed in the commit whose trailer reads `R-343 · UPK-238`.
