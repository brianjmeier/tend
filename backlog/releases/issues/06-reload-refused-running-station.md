# REL-06 — A station whose running build the new daemon refuses reloads itself

ID: REL-06
Status: needs-triage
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
