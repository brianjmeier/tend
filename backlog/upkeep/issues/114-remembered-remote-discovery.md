# UPK-114 — A brief timeout reaching the devbox no longer drops its actions from agents' tool lists

ID: UPK-114
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-172 (report 77). When the Mac's catalogue read from dev-brian timed out or its connection closed, every Mac agent's tool list lost all of the devbox's station actions (Workers, PRs, Backlog: 26 tools) until the next good read; 18 times in 30 minutes on alpha.151 while the devbox was healthy. `procedures.tools` (agent branch) in `apps/daemon/src/machines/remote-routing.ts` read each machine's catalogue fresh on every call and returned `[]` for a machine on any failure. Nothing remembered the last good read.

## What

- The router keeps each machine's last good discovery (catalogue and station listings) with the time it was read, from the injected discovery clock (`agentDiscovery.clock`, was `timers`).
- A failed or timed-out read still notes the failure in the log, then serves that discovery if it is younger than `REMOTE_DISCOVERY_STALE_MS` (10 minutes). Past the limit, or with none, the machine lists nothing as before.
- The remembered discovery is dropped when the machine leaves `machineIds()` or its client is gone.
- Remembered listings go through the same `stationOwner` filter as fresh ones, so a station that moved machines is not served from the old one.
- A call to a remembered action on an unreachable machine already refuses with `The machine "<id>" is unreachable.` (`MachineUnavailable`); no change needed there, now covered by a test.

Tests: `apps/daemon/src/machines/remote-routing.test.ts` (a failed read keeps the last good read; past the stale limit lists none; a removed machine or gone client forgets; a moved station isn't served; a remembered call on an unreachable machine names it).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
