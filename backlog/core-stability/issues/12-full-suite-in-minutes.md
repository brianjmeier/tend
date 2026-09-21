# CS-12 — The full suite answers in minutes, not half an hour

ID: CS-12
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-21
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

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
