# CS-04 — Order build versions and refuse silent downgrade

ID: CS-04
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Core stability](../spec.md)

## Problem

The provisioner compares `buildId` and `artifactGeneration` for equality only
(`machines/machine-provisioner.ts:1196-1199`); any difference retires and
reinstalls the remote daemon (`:2505`, `:2575-2582`). Two desktops on alpha.15
and alpha.16 sharing one machine ping-pong redeploy it, each restart orphans
the daemon's children because the unit runs with `KillMode=process`
(`remote-user-service.ts:373`), and an older bundle ends up reading newer
state. The D037 cutover has no rollback after `stopLegacy()`
(`remote-maintenance-cutover.ts:52-63`) while the rollback-capable
`remote-service-cutover.ts:76-113` has no production caller. The only test is
"fail closed" (`daemon-channel-client.test.ts:863`).

## Outcome

A remote daemon is upgraded, never silently downgraded; the person sees the
skew and chooses; a failed cutover restores availability; children survive a
unit restart or are adopted.

## Acceptance criteria

- [ ] Builds compare by order (SemVer prerelease-aware); a newer remote is
  adopted, an older one is upgraded, and a downgrade requires an explicit
  choice surfaced in the machine's state with the two versions named.
- [ ] The state document records the build that last wrote it; a build older
  than that refuses to write and says so (pairs with CS-05).
- [ ] `runRemoteServiceCutover` (or a port of its `restoreAvailability`) is
  the production cutover; a failure after `stopLegacy()` restores the legacy
  unit and the test covers it.
- [ ] Unit restarts stop orphaning: `KillMode=mixed` with a drained stop, or
  explicit child adoption on the new daemon's boot; a test proves a session's
  pi child survives an upgrade or is reported gone.
- [ ] Readiness proofs (`awaitStarted` ~14 s, `awaitPersistentAdoption` 30
  tries) become log-attached timeouts of at least 60 s on first run, with the
  remote log tail in the failure message.

## Open questions / prerequisites

Whether children should survive or be adopted is a product choice about what a
session is across an upgrade; the audit found no re-adoption code, so today
they are silently lost. Say which in the ticket comments before building.

## Comments

2026-09-09 — Opened from the core stability audit. Brian: "Huge bug, great
find!" External evidence: Zed version-named server binaries; T3 Code
managed-server flag and #2770 readiness timeout; VS Code #3131.
