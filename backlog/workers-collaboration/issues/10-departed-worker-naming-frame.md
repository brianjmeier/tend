# WC-10 — A Worker gone between the glance and the read is a departure, not a naming failure on Workers' frame

ID: WC-10
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-18
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Workers on Brian's Mac has worn one frame since 17:00 Z on 2026-09-18:

```
arrival-failing — Worker naming failed for 4cedb24a-34e0-4bdd-8f43-1f1602e2ea4f:
The session "sess-c9dfe321-56cb" does not exist.
```

The session is a sub-worker (depth 2) that finished its node's work and was
archived by its supervisor. Nothing failed that Brian needed to know about;
the frame is still there because nothing clears it.

The path, from the transcripts and the code:

1. **The archive verb brings a node-standing Worker home first.**
   `contexts/workers/context.ts` `archive`: a child standing in a node cannot
   be archived where it is (the daemon's `archiveSession` has no owner door;
   only `move` does), so `workflows.comeHome` moves it into Workers and
   `archiveDirectly` archives it. The supervisor called it at 17:00:24.011 Z.
2. **The move fires Workers' arrival, detached.** `moveSession`
   (`apps/daemon/src/sessions/session-host.ts`) commits the move and then
   `void hostingPort.runArrival(targetContextId, …)` — the arrival runs while
   `archiveDirectly` proceeds: rest the conversation, kill the terminal, the
   owner's remove hook (clone retention at 17:00:26 Z), then the document
   write that removes the session.
3. **The arrival's reconcile named the session it had just seen.** Workers'
   `arrival.run` calls `workerController.reconcile`, whose `Seen` is
   `ctx.sessions` at the moment the arrival started — the just-moved
   sub-worker, idle. `scanRests` recorded its result (17:00:24.729 Z:
   `succeeded`, "Worker reported and returned"), `mailCompletions` mailed the
   supervisor (17:00:24.945 Z), and `nameOneLane` picked it as the first
   unnamed idle lane and called `tend.sessions.transcript`. By then the
   archive had committed; `requireSession` found no context holding the id:
   `The session "sess-c9dfe321-56cb" does not exist.` (17:00:29.432 Z, the
   `named.at` stamp on the roster entry, no title).
4. **A naming failure is thrown, and an arrival's throw is a frame.**
   `nameOneLane` turns the read's error into
   `Worker naming failed for <slot>: <message>`; `reconcileOnce` joins every
   failure and `throw`s; `runArrival` catches and
   `narrateArrival(activation, <message>)` writes the `arrival-failing`
   condition on Workers. `scanRests` treats the same read's failure as
   "diagnostics unavailable" and moves on; naming does not.
5. **Only a later successful arrival clears it.** `runArrival` narrates
   `null` after a run that returns; the loop's success never touches
   `arrival-failing` (`context-hosting.ts` preserves it while the context has
   an arrival hook). No session has been moved into Workers since, so the
   frame stands. The roster entry is `archived: true` and `named` is stamped,
   so nothing retries — the frame is the only residue.

## Outcome

1. **A session the daemon no longer holds is not a naming failure.**
   `nameOneLane` treats the daemon's "does not exist" (and a session that
   left `ctx.sessions` between the glance and the read) as a departure: no
   failure string, no `named` stamp — the next reconcile's `reconciledEntries`
   says `departed` or the remove hook has already said `archived`.
2. **Naming never fails an arrival.** The namer is an enrichment, not a fact
   the arrival owes: `reconcile` run from `arrival.run` skips `nameOneLane`
   (the loop names lanes every 30 s), or the arrival catches the naming
   failure and reports it on the loop's next tick instead of on the frame.
3. **The frame does not outlive its cause.** After a run of Workers' arrival
   or loop that completes without the failure, the condition is gone. The
   daemon side of this — whether a loop success may clear `arrival-failing`,
   or whether the context narrates its own arrival condition — is decided in
   this ticket; today the condition is the daemon's own and only the next
   arrival's success takes it back.
4. **The archive verb does not race its own arrival.** `comeHome` followed by
   `archiveDirectly` moves a session into Workers only to remove it; either
   the daemon archives through the owner door (as `move` does — the ADR's
   "kill and archive act before they commit and stay as they were" is the
   line to revisit), or the verb archives without moving and the roster's
   remove hook runs where the session stands.

## Shape

- `lib/worker-delegation.ts`: `nameOneLane` returns `undefined` on a
  not-found read and leaves the entry unstamped; `reconcileOnce` takes an
  option `{ naming: boolean }` and `arrival.run` passes `false`.
- `apps/daemon/src/contexts/context-hosting.ts`: `narrateArrival(…, null)`
  after a loop run that succeeds, or a `conditions.clear("arrival-failing")`
  the context may call — one of the two, decided in the PR.
- `apps/daemon/src/sessions/session-host.ts`: `archiveSession` accepts the
  owner door (`governsThroughOwner`) so the archive verb need not move first;
  or `contexts/workers/context.ts` `archive` stops calling `comeHome` when
  the daemon accepts the door.
- Tests: `worker-delegation.test.ts` — a lane whose session vanished between
  the glance and the transcript read is not a failure and is not stamped;
  `context-hosting.test.ts` — an `arrival-failing` narration is taken back by
  the path the PR chooses.

## Acceptance criteria

- [ ] Archiving a sub-worker that stands in a node, from its supervisor,
  leaves no condition on Workers.
- [ ] A transcript read that answers "does not exist" during reconcile leaves
  the roster entry without a `named` stamp and puts nothing on the frame.
- [ ] An `arrival-failing` condition on Workers is gone after the next run of
  Workers' code that completes without the failure.
- [ ] The frame Brian sees today clears on install without a manual arrival.

## Open questions

- Whether the roster's `named` stamp on a failed attempt (retry only after
  the lane moves) should stay for failures other than departure — the model
  refusing, a transport error — or whether those too belong on the loop's
  report rather than the frame.
- Whether `sessions.await` answering "Tend's agent tools are unavailable" at
  exactly 60 s regardless of `timeoutMs` (seen three times in the same
  supervisor session: 16:51:07, 17:06:06, 17:07:20 Z) is a separate ticket;
  it is unrelated to the frame and did not lose mail.

## Comments

2026-09-18 — Opened with WC-09 from the live incident. Evidence: Workers'
`conditions` in dev-brian's `state-document.json`; roster entry `4cedb24a`
(`result.at 17:00:24.729`, `completionMailedAt 17:00:24.945`,
`named.at 17:00:29.432` with no title, `archived: true`); the supervisor's
`actions.workers.archive` call at 17:00:24.011 Z answered at 17:00:30.153 Z
in `sess-95faf4f7-9b5b.jsonl`. Clearing it by hand today: move any session
into Workers and let the arrival succeed.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#41 (P2)** in the 2026-09-22 prioritization.
Assignment: S · Sonnet 5 · medium effort — Small code surface (lane-naming.ts, context-hosting.ts's arrival-condition narration) but real daemon-lifecycle race-condition reasoning (archive-then-arrival ordering) and an open architectural choice — opus per the rubric's daemon-lifecycle/ambiguity carveout, despite the small diff size.

Out of date:

- Confirmed still open: examples/contexts/brian/lib/lane-naming.ts's `nameOneLane` (lines 68-118) still wraps the transcript read in a single try/catch that turns ANY error, including 'does not exist', into `failure = "Worker naming failed for ..."` with no not-found special case — the exact bug described. Only the docs ticket-filing commits exist (f65466ee/7e763291); no code fix commit matched git log --grep WC-10.

Needs Brian:

- Whether a loop success may clear the daemon's `arrival-failing` condition, or whether the context should narrate/clear its own — the ticket explicitly leaves this design choice open for 'the PR' to decide.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.
