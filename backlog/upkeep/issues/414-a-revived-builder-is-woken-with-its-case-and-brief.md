# UPK-414 — A builder that Upkeep wakes mid-build gets its case and its brief again

ID: UPK-414
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-561 (report 305). The keeper switched the Mac to alpha.239 while the R-557 builder had just started. The builder came back with only "Continue the interrupted work" and Upkeep's `BUILDER_REVIVED` ("Upkeep woke you: you stopped mid-build. Your checkout has your work; carry on."). That message named no case and had no spec, and the checkout was clean. The builder guessed R-21 and held, and the keeper had to write the spec again by hand. Upkeep's own state already knows which case each builder holds and that case's spec.

## What

`reviveResting` and `reviveExited` (`examples/stations/brian/stations/upkeep/station.ts`) now wake the builder with `revivedWords` (`brief.ts`, next to `buildBrief`). It names the case by id and title, then says "If your conversation still has this build, carry on from your checkout; if it doesn't, start from this brief", then repeats the same `buildBrief` the builder was started with. `BUILDER_REVIVED` is gone. The fix phase had no bare revive message, so nothing changed there. Size: reload.

Tests (`tend.station.test.ts`): a building case whose builder exits, and another whose builder rests, are each woken with mail naming the case id and carrying the spec's title and change. The two revive-count tests now match on the case id and still count one wake per stop.

## Comments

Landed with the fix commit that carries `R-561 · UPK-414`.
