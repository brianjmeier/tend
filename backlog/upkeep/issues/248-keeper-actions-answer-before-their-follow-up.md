# UPK-248 — Upkeep's writeSpec answers as soon as the spec is saved, not after every queued builder has started

ID: UPK-248
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-357 (report 212). The keeper's `actions.upkeep.writeSpec` saved the spec, then awaited `startBuilders` (one start at a time, each a clone, a session and a rename) before it answered. One call waited minutes behind every queued builder, and a pass stopped meanwhile failed it with "the pass was stopped while it waited on actions.upkeep.writeSpec" although the spec was saved and its builder running (R-354, R-355). The retry was refused with "R-355 is building; it is not the keeper's to change", so the keeper could not tell what was on record.

## What

- `writeSpec`, `landed`, `merge`, `notTend`, `hold` and `dismiss` answer once their state change is saved. What follows (starting builders, telling the keeper and reporters, resting a builder, drawing) runs after the answer as managed work (`tend.manage` where the daemon has it). A stop after the save never reaches the caller as an error; the next pass's "starting builders" step starts any builder the stop left queued, and a start that fails is still recorded on the case as `buildRefused`.
- A spec written again for a case already building is refused naming the spec on record: "R-1 is already building on the spec you wrote at 12:00 UTC".

Tests: `examples/stations/brian/stations/upkeep/tend.station.test.ts` (writeSpec answers while its builder never finishes starting; a stop during the start still answers and the next pass starts it; a failed start after the answer is recorded; a second spec names the one building; a stopped landed call answers and its spawned builder is recorded once). The fixture's `invoke` drains the managed follow-up; `call` answers without it.

## Comments

- Landed in the commit carrying `R-357 · UPK-248`.
