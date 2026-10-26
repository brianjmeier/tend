# UPK-105 — Upkeep runs as many builders at once as its buildersAtOnce setting allows, six unless set

ID: UPK-105
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-168 (report 74). Brian, 2026-10-26: "I would want you to be able to do more in parallel. There's so many things queued." Nine specs waited behind three builders, because `BUILDERS_AT_ONCE = 3` in `examples/stations/brian/stations/upkeep/memory.ts` capped `toBuild`, and the `writeSpec` description said "three at most at a time".

## What

Slice 1 of R-168: the cap is a setting.

- Upkeep declares `UPKEEP_SETTINGS` with `buildersAtOnce` (Settings › Stations, or `upkeep/settings.json`), default `"6"`. `settingsOf` reads it from `tend/settings` into `Settings.buildersAtOnce`, refusing anything but a whole number above zero, naming the setting.
- `toBuild` takes the cap; the constant is gone. The `writeSpec` description and the README say the setting.

Tests: `upkeep/settings.test.ts` (no config is six, a set value, a bad value is refused), `upkeep/tend.station.test.ts` (six build and the seventh waits; a cap of two holds the third).

Slice 2 (placing a builder on whichever machine has room, the devbox when the Mac is full) is not in this ticket; it went back to the keeper.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
