# CS-12 — The full suite answers in minutes, not half an hour

ID: CS-12
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-21
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: L
Model: Opus 5.5
Effort: medium

## Problem

`bun test` over the whole tree is the only gate that means anything (CI runs no unit
suites — see the alpha gates), and it takes 25–35 minutes on the Mac. The alpha.43 gate on
2026-09-21 was still running after 30 minutes at ~2,300 passes. That length has costs beyond
the wait: suites with fixed timeouts fail under full-suite load and pass alone
(`examples/contexts/templates.test.ts` at 5 s; twelve `makeDirectoryFingerprinter` cases in
`apps/daemon/src/contexts/context-hosting.test.ts` at 5 s in this run, each an
`InterruptedException` out of the discovery-worker subprocess), so a red gate needs a second
run to read, and every alpha install waits an hour for confidence it should have in five
minutes. Brian, 2026-09-21: "this testing times are crazy, we need to improve that later".

## Outcome

One command runs the whole tree in a bounded, predictable time on the Mac, and a failure in
it is a failure — not a timeout that a rerun clears.

## Acceptance criteria

- [ ] Measure first: a per-file duration table for one full run (bun's reporter or a wrapper),
  with the top twenty files by wall time and the reason for each (real-git fixtures, packaged
  daemon boots, discovery-worker subprocesses, fixed sleeps, harness renders).
- [ ] The packaged-daemon gate, the real-git suites and the discovery-worker suites are named
  as a separate tier that the default command still runs but that is scheduled first and in
  parallel with the fast tier, so the wall time is the slow tier's, not the sum.
- [ ] No fixed timeout in the tree is shorter than the operation it bounds under load; timeouts
  that exist to catch hangs are generous (30 s+), and the tests that hit 5 s under load are
  fixed at their cause (a shared discovery worker per file, TestClock over sleeps) rather than
  by raising numbers.
- [ ] The full run's wall time is recorded before and after, and the alpha-gates memory / the
  README's gate sentence follow the new number.

## Comments

- 2026-09-21 — Filed during the alpha.43 gate. Rule of thumb from the runs so far: ~17 min
  on a quiet machine, 25–35 min with a Vite dev server, a tauri build or a browser harness
  running beside it.

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **needs-triage**.
Ranked **#55 (P2)** in the 2026-09-22 prioritization.
Assignment: L · Sonnet 5 · medium effort — Cross-package test-infrastructure work (Bun test runner tiering, Rust cargo gates, discovery-worker subprocess timing) with real risk of introducing new flakiness; needs judgment about which timeouts are structural vs. incidental.

Definition gaps:

- 'Measure first' is an investigative step, not a checkable acceptance criterion — there's no target number (only 'bounded, predictable') so an agent cannot self-verify success without someone setting a concrete ceiling (e.g. '<10 minutes wall time').
- 'No fixed timeout in the tree is shorter than the operation it bounds under load' has no enumerated list of which timeouts qualify; the ticket names only two examples (templates.test.ts 5s, makeDirectoryFingerprinter 5s) out of presumably many more across the tree.

Proposed acceptance criteria:

- [ ] Set an explicit target wall-time ceiling for the default full-suite command (e.g. under 10 minutes on the reference Mac) before starting, so the 'bounded, predictable' outcome is checkable.
- [ ] Produce the per-file duration table as a committed artifact (e.g. tooling/verification/suite-timing.md) with before/after numbers, not just a comment in the ticket.

Needs Brian:

- Brian should confirm the target wall-time ceiling and whether CI parallelism/hardware changes are in scope or only test-level fixes.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.

2026-09-23 — Flaky timer test: `apps/daemon/src/sessions/board-presence.test.ts`
"the sweep timer runs only while hands are on" waits a fixed real 20 ms for a
sweep that writes to disk; under CPU and disk load it failed 8 of 15 runs at
line 206. Its injected-clock rewrite is tracked on
[REL-02](../../releases/issues/02-fast-alpha-gate.md) (PR #230).
