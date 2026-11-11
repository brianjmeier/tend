# UPK-393 — A station load waiting on the configuration owner says so, never "no daemon", and the connection keeps answering

ID: UPK-393
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-536 (report 245). After Brian allowed a Workers replacement proposed by a devbox Worker, the load stayed pending on the Mac that owns the configuration. Every retry answered "no daemon at /tmp/tend-daemon-…/tend.sock" while the devbox daemon was up, so the Worker and the Lead diagnosed a broken session link. `procedures.ts` turned `StationLoadPendingError` into a `ProcedureInfrastructureFailure` 500 carrying only a message, and the channel client read every 500 without a machine as its own (`local`) machine unavailable, which `refusalOf` speaks as "no daemon".

## What

- `StationLoadPending` (`station-load-pending`) joins the station refusals in `packages/protocol/src/station-refusals.ts`, with the one wording owner `stationLoadWaitsOnOwner(requestId)`: "Station load <id> is waiting for the Tend app that owns your configuration to take it. Retry the same request ID; it lands once." No machine is named: nothing on the devbox knows the owner's name.
- `pendingLoadAsInfrastructure` (procedures) keeps a pending load a 500 with nothing retained, now caused by `StationLoadPending`; the server answers it as `{error: {code: "station-load-pending", message}}`. The channel client decodes that code on a 500 as the refusal, not `MachineUnavailable`, so nothing marks the connection down. `refusalCodeOf` speaks the code beside the sentence.
- The origin's owner wait (`remote-source-publication-relay.ts`) uses the owner wording.
- Out of scope: surfacing station-replacement asks beyond the Worker's board (Workers moves core asks onto the board by design, R-160).

Tests: `daemon-server.test.ts` (a stamped load held pending reaches the channel client as `station-load-pending` with the owner wording, never `MachineUnavailable`; on the same connection `sessions.send` and `sessions.peers` answer; after settling, the same request ID lands once), `cli.test.ts` (`refusalOf` gives the sentence and the `station-load-pending` code, not unreachable), relay and wc05 tests read the new wording.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
