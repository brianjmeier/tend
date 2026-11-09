# UPK-390 — Watching another machine's given files backs off while that machine is out of reach, and logs only when it starts failing and when it recovers

ID: UPK-390
Status: done
Type: bug
Created: 2026-11-09
Project: upkeep

## Why

R-529 (report 288). While dev-brian was out of reach on 9 Nov (the Mac's gcloud login had expired, so its IAP tunnel failed with auth-required from about 08:55 UTC), the Mac's daemon logged "Tend could not read the files brian_theoai_ai@dev-brian gave: Error: brian_theoai_ai@dev-brian is out of reach." at error level about every 5 s: 2,032 lines by 13:14, and 8,600+ from 6 to 8 Nov. The flood hid the errors that matter, and the polling did nothing until a person signed in again.

`watch` in `apps/daemon/src/machines/downloads.ts` looped `source.given` and, on any failure, reported at error level and slept a fixed 5 s.

## What

- A failed read waits 5 s, then twice as long after each further failure, up to 5 minutes. A read that succeeds resets the delay. The waits use the injected timers.
- Tend logs one error line when watching a machine starts failing ("Tend cannot read the files <machine> gives: <reason>; it retries with backoff."), one more only when the reason changes, and one info line when it recovers ("Tend reads the files <machine> gives again.").
- Reachability: the machines layer exposes no reconnect event (`RemoteStationCoordinator` has `clientForMachine`, `linkGeneration` and `connectForMachine`, nothing to subscribe to), so the watcher does not wait on one. The 5-minute cap bounds what the backoff costs once a machine is back.

Tests in `apps/daemon/src/machines/downloads.test.ts` drive a source that keeps failing with "out of reach" on a test clock: one error line across nine attempts with gaps 5, 10, 20, 40, 80, 160, 300, 300 s; one recovery line and a 5 s delay after a success; a changed reason logs once more.

## Comments

- Landed in the commit "fix(downloads): watching an unreachable machine's given files backs off and logs only its changes" (trailer R-529 · UPK-390). Size: install.
