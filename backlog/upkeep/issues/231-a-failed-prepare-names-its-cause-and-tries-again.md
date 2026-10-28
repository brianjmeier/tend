# UPK-231 — A failed update prepare names why the running build could not be read, and tries again on the schedule

ID: UPK-231
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-339 (report 200). On the Mac (alpha.186), alpha.187 published but never prepared: the update line stayed at "Could not prepare alpha.187: The running daemon did not say which build it is." through every check from 19:25Z to 19:29Z, and `updates.install` answered "Nothing is ready to install", while `curl /v1/health` on the same socket answered the build in 10 ms.

Two faults stacked. `running_build_id` (`native/tend-shell/src/desktop/update_stager.rs`) turned every failure — connect, timeout, a closed or malformed answer, a non-200, a decode error, a rejected identity, a missing build — into the one SILENT sentence, so the cause was invisible. And a refused prepare (`Prepared::Refused`) was retried only by a person's check: scheduled, wake and poke checks (`updates.install` pokes) rested on the refusal, so one transient failure while the daemon was swapping held the install until someone pressed Check.

The live read was reproduced against the installed daemon: five reads out of five answered the build, so the health shape, the socket path and the kept-alive read are sound; the stuck line came from the first attempt landing during the 19:24Z daemon swap and nothing retrying it.

## What

- `round_trip_classified` (`uds.rs`) keeps what failed: a refused or unconnected socket with its error kind, a timeout, or an unanswered request.
- `running_build_id` returns `RunningBuildFailure`, and the update line names it: "could not connect to <socket>: <kind>", "no answer within 3 s", "the connection closed without a whole answer", "status <n>", "the health answer did not decode: <serde error naming the field>", "identity rejected: <field>=<value>", or "the health answer names no build".
- Every check, scheduled ones included, retries a refused prepare of the same build without downloading again. The check ticker records when it fires next, and a refused prepare's line ends "Trying again at HH:MM." in local time.
- `packages/protocol/src/daemon-health-cases.json` is the health shape agreement: the daemon's real `/v1/health` answer must have the shape of one case, and the shell stager must read the build of each case through a real socket.

Tests: `update_stager.rs` (each failure's distinct line; every health case read through a socket; a failed read is the refusal sentence), `updater.rs` (a scheduled check retries a refused prepare and the line names the next try), `update_checks.rs` (the ticker records its next fire; the local clock time), `uds.rs` (a read timeout is told apart), `daemon-server.test.ts` (the daemon's health answer matches a case).

## Comments

- Landed in the commit carrying `R-339 · UPK-231`. Install size: shell and daemon test code; the keeper verifies the next build prepares and installs on the Mac.
