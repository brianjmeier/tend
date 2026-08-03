# 05 — Loop hosting

Status: resolved
Blocked by: 04
Plan: §6 (loop ownership, closures run concurrently), §7 (frame)

Tend owns the cadence: scheduling, supervision, backoff, and the
narration of failure.

## What must be true

- First run at activation; next scheduled `every` after a run
  completes — the loop never overlaps itself.
- Failure doubles the next wait (2×, 4×…), capped at max(5m, `every`);
  success resets.
- The labeled failure prints on the frame (`loop-failing`); the frame
  clears per the §7 re-derivation rule when the loop succeeds.
- Loop, commands, and arrivals run concurrently — only the loop never
  self-overlaps.
- Reactivation cancels the old schedule; a removed context's loop
  stops.

## Notes

Graying of the region interior is the client's side (ticket 06 renders
the frame; the gray rides the `loop-failing` kind).

## Answer

Landed as `src/loop-host.ts`, 8 tests, driven by injectable timers.

- First run fires at activation; the next is a one-shot timer set only
  by the completion before it — overlap is structurally impossible.
- Failure narrates `loop-failing` (first line of the message, ≤240
  chars) and doubles the wait: 2×every, 4×… capped at max(5m, every);
  success clears the narration and resets the cadence.
- Conditions the loop does not own ride along untouched; a healthy pass
  writes nothing — the revision stands still.
- `stop()` drains: it resolves when the in-flight run has completed,
  after which the loop never writes again. That ordering (loops drained,
  then writer closed) is what let the narrate-failure catches be
  deleted rather than justified.

Gates: green with 04 (450 bun / 0 fail · tsc clean · builds · cargo).
