# ST-22 — Saved station settings reach the running code

ID: ST-22
Status: ready-for-agent
Type: bug
Created: 2026-09-23
Blocked by: none
Spec: [Stations](../spec.md)
Project: Stations
Was: headless run of main 615df5b3, 2026-09-23 (runbook §8.3)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

After `stations.configure` saves a station's settings, `stations.list` shows the
new values and a pending version appears. `host.reload` of that version then
runs the **old** settings. The station's code reads its settings from
`import values from "tend/settings"`
(`examples/contexts/brian/contexts/workers/tend.context.ts:1`), and that module
is baked into the controller bundle, which a settings-only change never
rebuilds. This happened for the shipped Workers and again for a customized
Workers after its `repositories` changed. The only workaround is to edit any
source file so the entry graph gets a new fingerprint, then reload.

- The build inlines the file as it was when the build ran:
  `apps/daemon/src/contexts/context-build.ts:77-107`
  (`settingsModuleSource` → `export default {…}`, registered as the
  `tend/settings` built-in module).
- `settings.json` is not part of the activation fingerprint, which hashes only
  the entry import graph (`apps/daemon/src/contexts/context-discovery.ts:1291-1327`).
  A settings-only edit changes `whole` and leaves `activation` as it was.
- Hosting then reuses the running bytes. `readyEntryFor`
  (`apps/daemon/src/contexts/context-hosting.ts:1959-1977`) sees the same
  `activationFingerprint`, admits the new values into `config`/`settings`, and
  returns `contextSource: retained.contextSource`: the old bundle, with the old
  `tend/settings` inlined. The pin written from that pair
  (`state/context-pins/<id>/context.mjs`, `context-pin.ts`) keeps the stale
  module across restarts.

The result is that the board says one thing and the code does another. Settings
and `stations.list` show the new values while the controller acts on the old
ones.

## Outcome

A saved settings file takes effect on the next reload, with no source edit.
Either the controller is rebuilt when `settings.json` changes, or `tend/settings`
reads the admitted settings at activation instead of being inlined at build.
The daemon owns the choice. The station author sees nothing change.

## Acceptance criteria

- [ ] A hosting test: activate a station whose controller exports the value it
  imported from `tend/settings`, change only `settings.json`, reload the pending
  version, and observe the new value in the running controller (not just in
  `stations.list`). It fails on main today. Proof: that test in
  `apps/daemon/src/contexts/context-hosting.test.ts`.
- [ ] The same holds after a daemon restart from the pin. Proof: the test
  restarts hosting from the written pin and reads the new value.
- [ ] A view-only edit still reloads without re-evaluating the controller, which
  is the reason the activation fingerprint exists. Proof: the existing view-only
  reload tests stay green.
- [ ] A settings change that moves the station, `machine: "local"` → `"devbox"` in
  `settings.json`, moves the built context on the next reload. The pin reads `pinned devbox,
  declared devbox`, and a new Worker lands on the devbox, with no source edit. Proof: a hosting
  test that changes only the `machine` value and asserts the activation's machine, plus the live
  step below repeated for `machine`. (Added 2026-09-23 from the live check; same root cause.)
- [ ] Live proof: on a fresh world, Configure Workers' `repositories` from
  Settings, press Reload, and the New worker intake offers the new repository.
  Screenshot under `../evidence/`.

## Comments

2026-09-27 — `f68d2415c` adds `settings.json` bytes to the controller
activation fingerprint. A settings-only change now rebuilds the inlined
`tend/settings` module, and focused hosting tests cover the running action,
pin restart, and local-to-remote declaration. The local alpha.50 install
showed a settings save as `outdated` and Settings → Stations → Reload Workers
then `active`. The exact fresh-world Workers intake screenshot and an actual
new Worker on the moved remote machine remain open; dev-brian's IAP credential
requires interactive reauthentication. See
[alpha.50 local smoke](../../alpha-launch/evidence/2026-09-27-alpha50-local-smoke.md).

2026-09-23 — live check (main 615df5b3, alpha.46): **the same root cause also strands a station on
the wrong machine.** Filed here rather than as a new ticket.

- **The goal.** Move Workers to the devbox for the WC-07 check.
- **What did not move it.** Each of these left the pinned build's inlined `tend/settings` at
  `machine: "local"`, so the built context stayed on `local`:
  - `settings.json` edited to `machine: "devbox"`;
  - then a README edit and `host.reload`;
  - then `stations.configure`.
- **The runbook §8.3 workaround did not help either, and the reason is this ticket's mechanism.**
  A README is not in the entry import graph that the activation fingerprint hashes
  (`context-discovery.ts:1291-1327`). So the edit changed nothing that forces a rebuild, and
  `readyEntryFor` reused the old bundle again. The workaround works only for an edit to a file the
  entry imports.
- **What worked.** Forcing the value in the context's own source,
  `workersSettingsOf({...values, machine: "devbox"})` in `tend.context.ts`. After that the snapshot
  pin read `{workers: pinned devbox, declared devbox}`.

This is worse than a stale value. `machine` decides where the station runs, so Settings says one
machine and the station runs on another. An acceptance criterion for it is added above. Evidence:
the setup notes in [WC-07's live-check comment](../../workers-collaboration/issues/07-hosted-worker-landing-refused.md)
and [wc-07-c-01-workers-on-devbox.png](../../workers-collaboration/evidence/2026-09-23-live/wc-07-c-01-workers-on-devbox.png)
(after the source workaround).
