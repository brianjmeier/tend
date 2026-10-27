# UPK-128 — After a restart, Upkeep revives resting builders at once instead of holding them two hours later

ID: UPK-128
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-204 (report 102). The Mac rebooted at about 20:00 UTC on 26 Oct with six builders mid-work. Their sessions came back resting: alive, not exited. `reviveExited` (`upkeep/station.ts`) counted an alive, not-exited builder as fine and returned, so `BUILDER_REVIVED` went out only to exited builders. The six sat until `BUILDER_IDLE_MS` (2 h) tripped the STOPPED hold, and the keeper re-sent six specs by hand. Nothing was built for about three hours.

## What

- A case keeps `revived` in `upkeep.json` (decoded as `false` when absent; reset when a build starts).
- A building case whose builder is alive, not exited and not running, and not yet revived, is marked revived and sent `BUILDER_REVIVED` once, at once. A station reload reads the mark and sends nothing again.
- A builder that rests again after that falls to the existing two-hour STOPPED hold. An exited builder keeps today's path (woken once per stop), and that waking counts as its revival.

Tests: `upkeep/tend.station.test.ts` ("a builder that comes back resting mid-build is woken once at once, even across a reload; resting again it goes back to the keeper after two hours"); the exited-builder and two-hour tests stay green.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
