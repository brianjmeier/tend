# UPK-210 — A hosted station whose source moves on mid-transfer, or whose machine's channel drops, syncs again instead of showing "refused"

ID: UPK-210
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-309 (report 178). The PRs station, hosted on dev-brian, showed "The hosted station transfer was refused." from 14:07Z and stayed on its old code until a person reloaded it. Its source in ai-sharing changed on the Mac (a pull at 14:07:49Z) while a transfer was being collected, and the devbox channel was timing out after its redeploy.

`syncStation` (`apps/daemon/src/machines/remote-stations.ts`) collects a snapshot up to twice and keeps one only when its fingerprint matches the one hosting found. When the source had moved on, both attempts missed and the coordinator threw the same "refused" text the receiving daemon's answers use. The watcher's change landed while that pass was running, so hosting coalesced it into the failing pass and no later sync ran. A channel failure returned quietly and nothing retried it when the machine answered again.

## What

- A collected snapshot whose fingerprint no longer matches gives the sync up without a failure, and the coordinator asks hosting for another pass (`onResyncWanted`), which syncs the current fingerprint. If the collected bytes disagree with the same fingerprint twice in a row, that is a failure ("The station's files do not match the version Tend found for it."), never an endless resync.
- A sync, upload or activation that fails because the machine's channel is down or timed out keeps the station's current code, shows "The last sync did not reach dev-brian; this station keeps its current code and will retry when dev-brian answers.", and asks for a pass once that machine's next snapshot arrives. The note clears when a sync reaches the machine.
- "Refused" is kept for the receiving daemon's answers and says what it refused: "The hosted station transfer was refused: the host answered transfer digest … for …", or "The hosted station activation was refused: …".
- Station hosting registers for the coordinator's resyncs and runs a pass after the current one.

Tests: `apps/daemon/src/machines/remote-stations.test.ts` ("a hosted station sync that cannot finish this pass") and `apps/daemon/src/stations/station-hosting.test.ts` ("a resync the remote coordinator wants runs another pass on its own…").

## Comments

- Landed in the commit carrying this ticket (trailer `R-309 · UPK-210`). Size: install. No station code changed.
