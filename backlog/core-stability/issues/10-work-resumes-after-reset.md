# CS-10 — Every Worker that was running is working again after a reset

ID: CS-10
Status: wontfix
Type: feature
Project: core-stability
Priority: unprioritized
Created: 2026-09-17
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: XL
Model: Opus 5.5
Effort: xhigh

## Problem

A reset — the daemon restarting on either machine, the devbox rebooting, the
Mac app swapped to a new build, the laptop sleeping through the IAP tunnel —
leaves Workers alive but not working. The boot sweep
(`apps/daemon/src/bootstrap/boot-revive.ts`) revives every conversation the
previous daemon left alive, through the same Revive a person presses, a few at
a time. That is "connected as it was": the pi child is back, the lane wears
its model and thinking, every owner hears it. It is not "working as it was":

- The revived agent comes back idle. Its interrupted turn is gone from pi's
  point of view, and nothing tells it so — no mail says "you were interrupted
  mid-turn at <time>; the last thing you did was <tool>; continue or say why
  not". A Worker that was running a 20-minute test suite sits at rest until
  Brian notices the silent dot.
- The contexts' own records do not hear the reset. Workers' roster still says
  `working`; a lane's stall reaper may kill and re-spawn what a revive would
  have resumed (see the stall-kill finding of 2026-09-14); PRs' claims and
  handoffs stand as they were; monitors miss ticks and their `previous` is
  stale.
- A reboot of the devbox is a different path from a daemon restart: the
  remote daemon's systemd unit comes up, but processes the Workers held
  (dev servers, watchers) are gone with the box, and the Mac's ownership
  ledger may hold `confirmed:false` until a reload
  (`remote-context-ownership-v1.json`, the alpha.24 flap).
- A context a session created for itself (the session-owned contexts of the
  workflow program, 2026-09-17) must be activated again *before* its owner is
  revived, from a durable record, or the Worker wakes into a world whose
  nodes vanished.
- A Mac app swap to the same version id needs `launchctl kickstart`
  (2026-09-14) and the Work profile's redeploy takes about a minute; during
  it the devbox Workers are alive and unreachable, which is a third kind of
  reset nobody tells them about.

Brian, 2026-09-17: "I want all workers that were running to resume after a
reset eventually."

## Outcome

After any reset, every Worker that was working is working again without a
person's press, and knows it was interrupted: the daemon revives it, tells it
what it knows about the interruption, and its context's record agrees with
the row. A Worker that cannot resume says why on its row. Session-owned
contexts stand before their owner wakes. The kinds of reset are named and
each has a test.

## Acceptance criteria

- [ ] A revived-by-boot conversation receives one mail from the daemon —
  the reset kind, when the previous daemon last heard from it, its last
  recorded tool call — and the Worker skill says what to do with it
  (continue, or report and rest). No mail for a revive a person pressed.
- [ ] Workers' roster reconciles on the revive fact: a row that was `working`
  is `working` again or wears the reason it is not; the stall reaper never
  counts the reset window as a stall.
- [ ] Monitors run once immediately after a revive and treat the gap as a
  gap, not a change.
- [ ] Session-owned contexts are re-activated from their durable owner record
  at boot, before the boot revive sweep reaches their owner; a record whose
  owner is gone is reclaimed.
- [ ] The devbox reboot path is tested on `dev-brian`: unit up, daemon
  reconnects, Workers revived, each told the box rebooted.
- [ ] The Mac swap path: devbox Workers are told the owner was away, once,
  when the channel returns.
- [ ] A reset during a `babysit` handoff or a `contexts.load` in flight lands
  on the recoverable side (the journal replays; the handoff resumes) and the
  Worker is told which.

## Open questions / prerequisites

- Where the "last thing you did" fact lives: pi's session JSONL (read
  resting, `conversation-host.ts` ~284) already holds the transcript; the
  daemon can read the last tool call without pi running.
- Whether the interruption mail is a daemon fact (generic: every program
  adapter gets it) or a Workers-context fact (userland reads `restedByDaemon`
  and mails). The SDK generality principle says the daemon states the fact;
  the context decides what to say.
- Ordering at boot between context activation, session revive and the
  remote sync — today revive runs after the wire opens and `void`ed; a
  session-owned context needs a place before it.

## Comments

2026-09-17 — Opened while designing session-owned workflow contexts: "dies
with its Worker" met "the Worker survives a restart", and the general form
is that nothing today resumes *work*, only processes.
- 2026-09-21 — The alpha.43 install showed the sweep's revives failing during the remote handover and not retried; that narrow bug is CS-13.

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **needs-triage**.
Ranked **#54 (P2)** in the 2026-09-22 prioritization.
Assignment: XL · Opus 5.5 · xhigh effort — This is a design-level, cross-cutting reset/resume story touching daemon boot order, session-owned contexts, roster reconciliation and live-hardware proofs, with an unresolved product-ownership question; it needs splitting before any agent can execute a piece of it.

Out of date:

- The 'Blocked by: none' header line understates the real dependency: CS-15's design (daemon that hosts a session owns reviving it) directly determines this ticket's shape, and CS-13 already carved out the handover sub-bug. Filing this as unblocked invites building against a soon-to-move foundation.

Definition gaps:

- Acceptance criteria are largely unverifiable as written: 'a revived-by-boot conversation receives one mail... the Worker skill says what to do with it' has no concrete mail schema or skill text specified.
- Open question is a real product-ownership fork: 'whether the interruption mail is a daemon fact... or a Workers-context fact' — this changes which package/layer the work lands in and needs Brian's or a lead's call before implementation starts.
- 'The devbox reboot path is tested on dev-brian' and 'a Mac swap path... told once when the channel returns' both require live-machine proof, not just unit tests.
- Comments note (2026-09-21) that the alpha.43 handover-failure sub-bug is now CS-13, and CS-15 (Brian's ruling) reassigns where revive-ownership lives — this ticket's scope needs to be re-cut once CS-15 lands rather than attempted as one unit today.

Proposed acceptance criteria:

- [ ] Split into at minimum: (a) interrupted-turn mail contract + Worker-skill instructions (mechanical once CS-15's stamp exists), (b) roster/stall-reaper reconciliation on revive, (c) session-owned-context re-activation ordering at boot, (d) live devbox-reboot and Mac-swap proofs. Each becomes its own ticket once CS-15 merges.

Needs Brian:

- Where the interruption-mail decision lives (daemon-generic fact vs. Workers-context-specific mail) — an SDK-generality product call.
- Whether to wait for CS-15 to merge before scoping this ticket's sub-tickets, or triage them in parallel.

Still waits on: CS-15.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

> *This was generated by AI during triage.*

### 15 December 2026 — Joined to [MACH-04](../../machines/issues/04-a-tendy-working-when-tend-restarts-is-working-again-after.md)

The hosting daemon resumes interrupted work, not just the connection. It reads turn boundaries from the conversation (81caac593b, 9a55a6fccc). With Automations on, the interrupted Tendy hears “Continue the interrupted work.” once. Idle Tendies stay idle. A turn the person stopped does not resume. A refused revival shows its reason on the row (e7a0a2ea7). A second Worker-specific wake could resume the same work twice.

The boot, listener and sidebar tests passed in 27 focused cases, including a program exiting before its daemon, a second restart, Automations off, a saved listener and a review handoff. These checks used stand-ins, not a live reboot or app swap. They do not establish that arbitrary child processes survived. [CS-13](13-boot-revive-outlives-the-handover.md) and [CS-15](15-the-hosting-daemon-revives-what-it-stopped.md) retain the separate remote handover and update scenarios.
