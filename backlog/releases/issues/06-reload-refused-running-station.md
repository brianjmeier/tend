# REL-06 — A station whose running build the new daemon refuses reloads itself

ID: REL-06
Status: done
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

Installing alpha.61 after the setup mirror left five remote stations `outdated` and Workers `failing: requests.list does not know the key "contextId"` until each was reloaded by hand from Settings › Stations (Q23 in [REL-05](05-merge-night-qa-20261002.md)). The old Workers build kept calling a verb with a pre-rename key the new daemon refuses, and nothing moved it onto its pending version.

## What

When a station has a pending version and its running build fails against the daemon it runs on, the pending version loads without a press, or one needs-you row offers to load it and says why. Which of the two is Brian's call.

## Ref

- Settings › Stations: `packages/renderer/src/shell/SettingsPage.tsx`
- Hosting pass: `apps/daemon/src/stations/station-hosting.ts`

## Comments

- 2026-10-02, decided by the orchestrator: the reload is automatic. When a running version fails against the daemon it runs on (its loop or arrival wears `loop-failing`/`arrival-failing`) and a newer passing version stands ready, hosting loads it inside the pass that sees both and the station's History gets one entry, authored by the station, subject "Reloaded on its own", body naming the failure in plain words. A try that fails stands on the frame as `reload-failing` ("The newer version would not load in place of the failing one: …") and is not retried until either version changes; Reload in Settings › Stations still works. A healthy running version with a pending one still waits for the press.
- 2026-10-02, built in `apps/daemon/src/stations/station-hosting.ts` (`reloadFailingRunningVersions`, run at the end of every pass). Remote stations are covered by the same code on the hosting daemon (dev-brian runs its own pass); their History entry is not written there, because a hosting daemon's change log is rebuilt from what the owner ships, so a remote self-reload shows only as the station loading its new version.
