# UPK-268 — Upkeep never loses a machine's reports quietly, and asks each machine only for reports changed since it last read

ID: UPK-268
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-384 (report 223). Devbox reports 152-158 took about three hours to become cases (R-377 to R-383), and the next pass already said they were "no longer listed". Each time the devbox's `reports.list` timed out, `acrossMachines("reports.list")` (`apps/daemon/src/machines/remote-routing.ts`) returned it under `unreachable`; Upkeep's `takeReports` and `withReports` read `hosts` only, said nothing, and `reportOfCase` found no devbox report. Every pass also asked for every report with every filing and recorded call: 730 KB from the devbox alone, the first answer to time out on a channel busy with station syncs.

## What

- **Daemon.** `reports.list` takes an optional `{ since: { [machine]: revision } }`. Each machine answers only reports whose revision is newer than its entry, and its `newest` revision; without `since` it answers as before and names no `newest`, so an older router still decodes it. The router forwards `since`, and asks again without it when a machine refuses it (an older daemon) but not when the machine is unavailable. `tend.reports.list(input)` passes the input through; the wire decoder accepts a host with or without `newest`.
- **Upkeep.** `report-book.ts` keeps the last good listing per machine. A host with `newest` is merged into what Upkeep holds; a host without it (an older daemon) replaces it, and Upkeep keeps asking it with no revision, as today. A machine named unreachable keeps its reports, is logged once per outage, and draws "<machine> reports unread since <time>" on the page until a listing from it arrives. A case whose report Upkeep has never read while its machine is unreachable is not handed to the keeper until it is read, so no mail says "no longer listed" for a machine that is merely away. `tend.reports.list` is called through a structural type, so the station still type-checks and runs against a daemon without `since`.

Tests: `packages/protocol/src/reports-wire.test.ts`, `apps/daemon/src/transport/procedures.test.ts` (since answers), `apps/daemon/src/machines/remote-routing.test.ts` (forwarding and the older-machine fallback), `apps/daemon/src/sessions/tend-handle.test.ts`, `examples/stations/brian/stations/upkeep/tend.station.test.ts` (devbox unreachable; since; a daemon without since), `tend.view.test.tsx` (the unread line).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
