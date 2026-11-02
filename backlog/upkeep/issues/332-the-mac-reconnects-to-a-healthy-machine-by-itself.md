# UPK-332 — The Mac reconnects to a healthy machine by itself, a hung connect attempt is bounded, and Retry connection starts a new attempt

ID: UPK-332
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-456 (report 271). After alpha.215's switch on 2 Nov, the Mac lost dev-brian and never got it back. The deploy failed at 20:14:05Z with "did not become ready within 120 s" against a service up since 20:12:02Z, and Retry connection seemed to do nothing. The only known way out was restarting Tend.

### What the supervisor was actually waiting on

Nothing. The report's leading suspect, an attempt that never settles and swallows every re-arm, was not what happened here. Sampling the Mac daemon's ssh children at 20:30Z showed a whole deploy attempt running every 20 to 30 s, from `uname` through the service proof. Every attempt failed and none hung. The silence had two sources:

- `deployState` in `remote-stations.ts` is a `reportOnChangeOrEvery` with a 30-minute reminder, so a repeating failure logs once.
- `deployFailing` in `machine-provisioner.ts` logs only the first "deploy stopped".

So "no deploy line for 13 minutes" meant the same failure repeating, and Retry's new attempts failed the same way without a line.

The hang is still a real gap, because `deployDaemon` took no signal and nothing bounded it. This change closes it, and the test reproduces it, but it did not cause this incident.

### Why every attempt failed

Alpha.215's memory shares (462beb677, UPK-325) made the daemon call `systemctl --user set-property --runtime <its service> MemoryMin=…` on itself at start. That writes `/run/user/<uid>/systemd/user.control/dev.michiadas.tend.daemon.service.d/50-MemoryMin.conf`. `exactRemoteUserServiceBase` requires `DropInPaths` to be empty, so from the moment the new daemon reserved memory, the Mac refused it. On dev-brian at 20:34:15Z, after a reboot, `systemctl --user show` still answered `DropInPaths=…/50-MemoryMin.conf`, written 4 s after the service started.

### Which part of the readiness question applied

The readiness wait failed on the service proof, not on a busy daemon. The proof runs before `/v1/health` and refused the drop-in each time. The wait's text couldn't say so because `RemoteUserServiceProofFailure` and `PersistentRemoteDaemonAdoptionFailure` carried no detail, and the later failures were a bare "unreachable" because the provisioner dropped the cause. Slow startup from session revival did not cause this, though the code had the same exposure, since `/v1/health` is probed with a 1 s limit. The longer wait below covers that case.

## What

- The service proof admits exactly one drop-in: the daemon's own `50-MemoryMin.conf` at its exact runtime path, and only after reading it and finding the text `systemctl set-property` writes with nothing but `MemoryMin=<n>` in it. Any other drop-in, more than one, or other content is refused as before. This also holds for the stopped-service proofs, because the runtime file outlives the process.
- A refused proof names what it saw (`DropInPaths=…`, `systemctl show exited 1`, `/v1/health exited 7`), and the provisioner keeps that as the cause.
- `readinessFailure` says what it probed and the last answer.
- A daemon whose service is proven but whose `/v1/health` times out (curl exit 28) gets `REMOTE_BUSY_READINESS_TIMEOUT_MS` (300 s) instead of 120 s. Any other failure keeps the ordinary bound.
- Every connect attempt is bounded through an injected `attemptWait`: 15 min for a deploy, which must outlast an upload plus the busy wait, and 2 min for a snapshot stream to open. An opened stream has no bound. On expiry the attempt is cancelled and logged with its phase, and retries with the existing backoff.
- A re-arm during a running attempt cancels it and starts a new one at once. `provisioner.cancelDeploy()` aborts the deploy's remote commands. A deploy asked for while a cancelled one winds down starts once that one has ended, instead of joining it.
- Every re-arm ends in a logged outcome: connected, the attempt's failure, already connected, nothing has asked for this machine yet, or failed for good and needs a restart.
- While disconnected, each attempt logs one line with its number, phase and reason. The existing de-duplicated lines stay.

## Comments

- Tests that failed before this change: `remote-machine-supervisor.test.ts` (never-settling attempt and stream, re-arm during either, one line per attempt, already connected), `remote-user-service.test.ts` (the own drop-in is admitted, changed content or a second drop-in is refused and named, a stopped service keeps it), `machine-provisioner.test.ts` (late-ready adoption with the reservation, probe and last answer in the failure text, busy daemon, cancelled deploy).
- "A signed-out machine still waits for a re-arm" passed before and after. It pins behaviour the change must keep.
- Without the reservation, the late-ready test passed before this change: a later attempt already adopted a service that became ready, with no second start. The incident's failure was the drop-in, so the test includes it.
- A cancelled deploy can't end if its own cleanup commands hang, because lock release runs outside the cancellation. Attempts then keep joining it and hitting their bound, so it is logged rather than silent. It is not otherwise solved.
- Size `install`: daemon code only, no station code changed.
- Landed in the commit that adds this ticket (R-456 · UPK-332).
