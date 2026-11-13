# UPK-471 — A machine out of reach for 10 minutes tells the person: a banner with the cause and a Try again now press, and one desktop notification each way

ID: UPK-471
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-669 (report 336). On 13 Nov from 21:56 to 22:42Z the Mac could not reach dev-brian (R-668). The daemon logged every failed redial, but nothing reached Brian: no banner, no notification. Every devbox session was out of reach for 45 minutes and Brian found out himself. The machine's connection state lived only in the supervisor (`apps/daemon/src/machines/remote-machine-supervisor.ts`) and the log; no client view model carried "out of reach since T, because X". Person mail and asks belong to a session, and a configured machine has none, so the alert needed its own surface.

## What

- The remote machine supervisor keeps `outOfReach: { since, cause }` per configured machine: `since` is the first failed redial after the last good connection (a manual re-arm does not move it), `cause` the latest failure in plain words, R-668's `plainCauseOf` first (`apps/daemon/src/machines/machine-reach.ts`). It clears on connect and on stop. One injected wait arms at the first failure for the 10-minute crossing, so the daemon publishes `alerting: true` at that moment; the threshold lives only in `MACHINE_ALERT_AFTER_MS`.
- The snapshot merger takes it through `setOutOfReach` and lists it as `machinesOutOfReach` (`{ machineId, label, since, cause, alerting }`, `packages/protocol/src/machine-reach.ts` with its decoder) on its own snapshot (the desktop's) and on HOME's page projection (the phone's, through the installation client). The renderer's snapshot decoder accepts it and refuses a bad shape.
- The shell draws one Banner per alerting machine beside the checks-off banner: "dev-brian has been out of reach since 21:56: its Tend service has settings this build doesn't recognise (50-CPUWeight.conf)." with "Try again now", which calls the client's `redialMachines` (`connections.rearm`, reason manual). A client without it (the phone) shows the banner only. Nothing shows under 10 minutes.
- `useOutOfReachNotes` sends one notification through the installed notifier port when a machine starts alerting, and one "dev-brian is back" when an alerting machine leaves the list. Only the desktop installs a notifier, so the phone stays quiet. A window opened mid-outage shows the banner without notifying.
- "Try again now" is counted in the optimistic-by-default try-again ledger: it is a press that retries, beside a banner that says what is wrong, not a refusal telling the person to retry.

Tests: `machine-out-of-reach.test.ts` (controlled clock, failing redial: set but not alerting at 9 min, alerting at 10 with since = first failure and R-668's cause; a reconnect clears it; a 2-minute drop never alerts), `machine-reach.test.ts` (decodes; bad shapes refused), `snapshot-merge.test.ts`, `daemon-snapshot-projections.test.ts`, `installation-client.test.ts`, `board-stream.test.ts`, `machine-out-of-reach.test.tsx` (sentence with short name, time and cause; Try again now re-arms; no banner under the threshold; exactly one notification on crossing and one "is back").

## Comments

- Landed in the commit carrying `R-669 · UPK-471`. Size install: daemon, protocol and renderer.
