# 05 — Loop hosting

Status: ready-for-agent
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
