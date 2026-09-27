# CS-13 — The boot sweep's revive outlives the remote handover

ID: CS-13
Status: needs-triage
Type: bug
Priority: unprioritized
Created: 2026-09-21
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Installing alpha.43 (2026-09-21 19:06Z) restarted the Mac daemon, which redeployed dev-brian
(~60 s). The boot sweep (`apps/daemon/src/bootstrap/boot-revive.ts`) ran while the remote
daemon was still coming up: the Mac daemon.log shows `sessions.revive failed: Was there a
typo in the url or port?` at 19:08:23Z and `sessions.revive failed: The socket connection was
closed unexpectedly` at 19:09:18Z, then nothing. Every dev-brian session stood "resting" with
a Revive press until Brian noticed and asked for them back; 38 were revived by hand over the
socket twenty minutes later (all answered 200). Brian: "revive all the sessions the update
stopped and also create a ticket to do that automatically."

CS-10 is the whole picture (working again, not only connected again). This is the narrow
bug inside it: the sweep gives up on a machine that is unreachable *because of the very
reset the sweep exists to heal*.

## Outcome

After a reset on either machine, every session the previous daemon left alive is running
again without a press — the sweep waits for the machine, then revives, and says in the log
which sessions it brought back and which it could not and why.

## Acceptance criteria

- [ ] A revive the sweep cannot deliver because the session's machine is unreachable is
  retried on that machine's readiness (the channel's reconnect / the redeploy's `ready`),
  not dropped; a bounded ladder, then one log line per session left resting.
- [ ] A test: the fake remote refuses the first revive with a transport failure and admits
  the second; the sweep ends with the session running and one revive delivered.
- [ ] The Mac daemon.log reads, per sweep, `revived N of M; left resting: <ids> (<reason>)`.
- [ ] CS-10 keeps the rest (interrupted-turn mail, rosters hearing the reset).

## Comments

- 2026-09-21 — Filed during the alpha.43 install. Hand recovery: list the alive sessions
  on the remote from the board, POST `sessions.revive {id, invocationId}` per session two
  seconds apart (38 sessions, all 200).
- 2026-09-21 — Brian's ruling: the hosting daemon should hold the running set and revive it itself (CS-15). Once CS-15 lands, the Mac's sweep covers only Mac-hosted sessions and this ticket's retry applies to those.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **needs-triage**.
Ranked **#20 (P1)** in the 2026-09-22 prioritization.
Assignment: S · Sonnet 5 · medium effort — Bounded fix (a retry-on-readiness ladder plus a log line) in one daemon module with a clear test already specified in the ticket, once CS-15's scope narrowing is either landed or explicitly deferred.

Out of date:

- The ticket's Outcome section ('every session the previous daemon left alive is running again... on either machine') is broader than the ticket's own second comment now scopes it to be (Mac-hosted sessions only, once CS-15 lands) — the Outcome paragraph itself was not updated to match the comment's narrowing.

Definition gaps:

- 'Blocked by: none' in the header does not reflect the ticket's own second comment: Brian's ruling moves ownership of remote-session revival to CS-15, after which 'this ticket's retry applies to those [Mac-hosted sessions] only' — the scope of criterion 2's test (today: any remote session; after CS-15: only Mac-hosted) will change once CS-15 merges, so implementing this literally as written today risks rework.

Still waits on: CS-15.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.
