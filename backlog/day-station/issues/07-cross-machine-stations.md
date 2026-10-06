# DAY-07 — Day's cross-station features work across machines

ID: DAY-07
Status: done
Type: feature
Priority: later
Created: 2026-10-01
Blocked by: DAY-05 (tend#455)
Spec: [Day station plan](../plan.md)

## Problem

From the DAY-05 review: two things assume Day and the station it works with run
on the same daemon.

1. **Context replacement.** Drafts are written on Workers' machine and the asks
   record is per machine. If Workers runs on the devbox and Day on the Mac, the
   assistant can't edit the draft and Day can't see the ask to Allow/Refuse it.
2. **`tend.stations.actions()`** lists only stations this daemon hosts, so a
   station on another machine is missing from "What the assistant may do".

Day runs on the devbox for now (Brian, 2026-10-01), where Workers runs, so
neither bites today. Both are the same machine-crossing gap.

## Outcome

Replacement drafts and asks, and the action listing, reach across machines the
same way the rest of the cross-station requests do; tested with a two-daemon
setup.

## Comments

- 2026-10-02 — what we found. Calls to a remote station's action were
  already forwarded over the daemon channel. But the hosting daemon admitted
  them against its own grant store, and it needed the issuing station to run
  there. So a grant Day minted on the Mac could never reach Workers on
  dev-brian, even once the action was listed. The asks record and the drafts
  are Workers' own files on its machine, and no core path reads them from
  another daemon (ADR 2026-09-23: requests never cross the link).
- The options we put to Brian:
  - A: list remote stations in `tend.stations.actions()` by reading each
    reached machine.
  - B: the reading daemon admits the agent's call (grant, issuer review,
    journal) and forwards it marked as admitted. The hosting daemon still
    checks access and confirmation.
  - C, for asks and drafts: (c1) Workers ships a draft's files inline to a
    caller on another machine; (c2) cross-daemon requests, which would need a
    new ADR; (c3) leave it, Day runs where Workers runs.
- Brian's rulings, 2026-10-02: A and B yes; C3 for now, with C1 filed as
  [DAY-10](10-replacement-drafts-across-machines.md).
- Built:
  - A: the new desktop-only daemon read `stations.actions` answers a daemon's
    own stations' listings. The reading daemon's coordinator asks every
    machine it reaches, keeps only the stations its ownership places there,
    and sets the new `runsOn` field to `{ host }` (`"here"` for local
    stations). A machine that cannot answer lists nothing that time.
  - B: `hosting.admitRemoteAgentAction`, wired into the router as
    `admitAgentAction`. It refuses an unlisted, unconfirmed or ungranted call
    before anything crosses, and runs the issuer's review. The hosting daemon
    runs a forwarded identity without a grant of its own, but still checks
    access and confirmation.
  - Day: a remote action switches like any other. The interim "proposals
    only" row marking was removed once B landed.
- Gaps we know of, not built:
  - A forwarded call is journaled on the reading daemon. The hosting
    station's `tend.stations.calls` does not list it.
  - An agent's `tools` listing still shows only this daemon's actions. Pi
    reaches unlisted actions by name, and Day's brief names them.
  - The trust boundary for the forwarded assertion is unchanged: the
    daemon-channel socket (§5).
- Evidence:
  - `tests/acceptance/station-actions-remote.test.ts`: two daemons over
    their real Unix transport (TEND_ACCEPTANCE=1).
  - `apps/daemon/src/stations/station-hosting.test.ts`: the three DAY-07
    tests.
  - `apps/daemon/src/machines/remote-routing.test.ts` and
    `remote-action-listings.test.ts`.
  - Docs: `docs/architecture.md` action routes, and an amendment to ADR
    2026-10-01 one-action-seam.
