# IH-01 — The Mac daemon serves before it reaches the devbox (S1)

ID: IH-01
Status: done
Type: task
Created: 2026-10-08
Priority: first — alone it ends the install minute
Blocked by: none
Spec: [install-handover](../spec.md) §0, §2.1

## Why

Every new-build boot of the Mac daemon takes 53–79 s from `starting` to
`ready` (alpha.78–.85 in the installed `daemon.log`), and the window shows
"Opening Tend… 0 machines" the whole time. The remote daemon runs the same
hosting pass in 8 s and the state migration takes 9 ms. The minute is one
await: `apps/daemon/src/bootstrap/daemon-sidecar.ts:505`
`await publicationRelay?.pollOnce().catch(() => undefined)` runs after
`reconcileDaemonBeforeServing` (`:499`) and before the socket is captured
(`:735`) and `ready` is logged (`:782`). `pollOnce`
(`apps/daemon/src/machines/remote-source-publication-relay.ts:58-66`) awaits
`connectForMachine` for every known machine, which is `supervisor.connect()`
(`remote-stations.ts:1850-1854`) — the provisioner's deploy
(`remote-machine-supervisor.ts:203-225`): IAP SSH master, preflight, upload,
remote stop/start/health, forward. Proof: alpha.82's Mac daemon started
22:52:18.951, the remote's own log (carried as a tail) shows the remote
SIGTERMed 22:53:06, restarted 22:53:17, ready 22:53:25, and the Mac logged
`ready` 22:53:35. Every other pre-serve await is local filesystem work
(`:287, 295, 316, 320, 328, 336-338, 366, 385, 400, 499`).

## What

The daemon logs `Tend daemon ready.` and serves its socket without waiting
for any machine. The relay loop (`publicationRelay.start()`, `:506`) still
registers the owner and reconciles on its first pass. Every boot phase and
every remote re-sync phase writes one log line with elapsed milliseconds so
the next tickets measure instead of argue.

Person-visible: the window opens on the board within seconds of a daemon
start; dev-brian's rows read `Uploading the Tend daemon to dev-brian…`
(today's words, `packages/protocol/src/snapshot-merge.ts:196-199`) until the
deploy finishes — IH-05 replaces those words.

## How

- `daemon-sidecar.ts:505`: do not await the poll (drop the line; `start()`
  runs the same pass on its loop with backoff). Caveat to keep honest: owner
  registration on each remote (`remote-source-publication-relay.ts:72-74`)
  now happens on the first loop pass, so for those seconds a hosted agent's
  `stations.load` answers `pending; retry the same request id` (`:245-249`)
  — already its honest answer; no change there.
- Boot phase stamps in `daemon-sidecar.ts`: one `daemonLog.info` per phase
  with `elapsedMs` since the previous stamp — artifact capture (`:287`),
  lock (`:295`), rename migration (`:316`), writer (`:320`), program
  adapters (`:328`), grants/accounts (`:336-338`), machine files (`:366`),
  conversations reconcile (`:385`), publication authority (`:400`), hosting
  local pass (`:499`), server (`:676`). Take the clock from the injected
  `realClock`, never `Date.now()` in the stamp code.
- Re-sync phase stamps: in `remote-machine-supervisor.ts` around
  `deployDaemon` (`:203-225`) and in `remote-stations.ts` around each
  station's `host.sync`/`host.activate` (`:1537-1543, 1573-1603`) — one line
  per station with bytes transferred and elapsed ms, on the injected clock.
- `daemon-boot.ts:6-20` is unchanged; `reconcileDaemonBeforeServing` keeps
  the local pass before the wire.

## Tests

- `apps/daemon/src/bootstrap/daemon-sidecar.test.ts`: boot with a fake
  publication relay whose `pollOnce` never resolves; assert the socket
  answers `/v1/health` and `ready` is logged. Boot with a relay whose
  `pollOnce` rejects; assert the same and that no error escapes boot.
- `apps/daemon/src/bootstrap/daemon-boot.test.ts`: unchanged behavior —
  the local pass still precedes serving.
- `apps/daemon/src/machines/remote-source-publication-relay.test.ts`: the
  first `start()` pass registers the owner and reconciles when nothing
  polled before it.
- Phase stamps: with an injected clock advanced between phases, the log
  (injected `daemonLog` sink) contains one line per phase with the advanced
  elapsed values; `remote-stations.test.ts` asserts a sync line names the
  station, bytes and elapsed ms.
- `tooling/verification/packaged-daemon.behavior.test.ts` (gate): the
  packaged daemon reports ready with no machine reachable.

## Done when

- `bun run test core machines` and `bun run test:gate` green.
- On the daily driver (Brian's press): after an install, `daemon.log` shows
  `ready` within seconds of `starting` and the phase lines; the window opens
  on the board while dev-brian still reads `Uploading…`.
- The measured residual (local pass + zellij sweep) is recorded in a
  comment here; IH-05 and the deferred pre-staging read it.

## Ref

Spec §0 (evidence), §2.1 (mechanism), §3 (waits table).

## Comments

- 2026-10-08 (build agent): Landed as `feat(daemon): serve before reaching any machine, and stamp boot and re-sync phases`. `daemon-sidecar.ts` no longer awaits `publicationRelay.pollOnce()` before serving; the relay loop's first pass registers the owner and reconciles. Each boot phase logs `elapsedMs` on the injected clock, the provisioner logs each deploy's duration, and `remote-stations.ts` logs each station sync with uploaded bytes and elapsed ms. Tests: `daemon-sidecar.test.ts` (a relay whose poll never resolves, and one that rejects, still serve `/v1/health` and log ready), `daemon-boot.test.ts` (the local pass precedes serving), `remote-source-publication-relay.test.ts` (the first `start()` pass registers and reconciles), `machine-provisioner.test.ts` and `remote-stations.test.ts` (phase and sync lines). Left for Brian: the installed-app check (after an install `daemon.log` shows `ready` within seconds of `starting` with the phase lines, and the window opens on the board while dev-brian reads `Uploading…`), and recording the measured residual (local pass + zellij sweep) here for IH-05.
- 2026-10-09 (simplify pass): The ticket's gate line names `tooling/verification/packaged-daemon.behavior.test.ts`; it was left untouched because it drives the probe tool against a fake daemon. The spawned-daemon cases in `daemon-sidecar.test.ts` ("a remote machine whose SSH never answers / refuses at once…") replace it: they boot the real sidecar with one unreachable remote, assert the ordered `Boot:` lines, `/v1/health` ready, and now also that the fake ssh ran and SIGTERM leaves none alive. Only the never-answering case guards the removed await; the refusing one guards that a failed pass does not escape boot. `createRemoteDaemonProvisioner` now requires `now`, so the maintenance bootstrap's deploy lines use the injected clock. A sync whose recovering activation was refused ends its line with ", but the host refused to activate it".
