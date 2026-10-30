# UPK-290 — The devbox stays connected when busy: one missed probe no longer redials, a reconnect doesn't re-sync unchanged stations, and the hot polling is cut

ID: UPK-290
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-407 (report 239). Brian saw "Reconnecting" on dev-brian almost all the time: 8 redials between 10:00 and 10:40 UTC on 2026-10-30. After a request deadline, `probe()` in `remote-machine-supervisor.ts` closed the snapshot stream as soon as one `client.ping` went unanswered, so a busy remote read as gone. Each stream reopen bumped the link generation, and `syncStation`'s fast path (`remote-stations.ts`) was keyed on that generation. So every station was activated again ("Synced station X … 0 bytes") and each activation set off a phone reconcile that spawns ssh commands. A 500 ms pass that landed while the stream was redialing also missed the fast path, because `currentClient()` reads undefined in that gap. On the Mac, every person-called session verb fanned out `sessions.archived` to every remote, and the renderer polls `sessions.agentInfo` every 5–30 s per open session surface.

## What

- Liveness: a probe pings up to 3 times, 15 s apart (a 30 s window, past the 5 s request deadline), through the injected wait. Any answer keeps the stream. Only 3 misses close and redial it.
- Re-sync: the "already asserted" fast path is keyed on the remote daemon instance (`daemonInstanceId` from the stream's open), not the stream generation. It also holds while the stream is momentarily down. A stream that redials the same daemon sends unchanged stations nothing. A changed station syncs over the client already held: no new deployment, no new link.
- Load: `sessions.agentInfo` routes like `sessions.recall`. When the session is live on a known machine it goes straight there, without collecting every machine's archive first.

Tests: `remote-machine-supervisor.test.ts` covers one missed ping followed by an answer inside the window (the stream stays), and pings missed past the window (it closes and redials). `remote-stations.test.ts` covers a redial to the same daemon (nothing sent), a pass during the redial gap (nothing sent), and a changed station after a redial (synced with one deployment). `remote-routing.test.ts` covers agent-info polls making no `sessions.archived` calls.

## Comments

Not done here, named for follow-up cases:
- Capability declarations are not cached by station version. `session-host.test.ts` ("session mail policy is reevaluated…", "snapshot churn reevaluates both capability callbacks…") pins that a declaration re-runs station code on every call, because `forSession` may read live state. Caching by version would serve stale grants, so that change needs a product decision. The `tools` catalogue is already cached per session, keyed on `agentToolInputs`. That key includes every station's `frame.kind` and `view.fingerprint` and the session's subtitle/refs, so churn anywhere rebuilds every session's catalogue.
- The forward: `daemon-channel-client.ts:530-538` reports any non-abort fetch error, including ECONNREFUSED/ENOENT ("Was there a typo in the url or port?"), as a transport failure. That makes `machine-ssh.ts` `invalidateMaster` kill the master, and the socket stays missing until the redial lands (backoff capped at 30 s). Re-installing only the forward while `-O check` passes would keep the link.
- Mac main-thread blocks: every 500 ms hosting pass runs `collectSnapshot` for each ssh station before the fast-path check. It then re-parses the worker's JSON and re-hashes every file on the main thread (`station-discovery-worker-client.ts`, `digestEncodedStationTransferFiles`). That pass is not wrapped in `mainThread.during`, which fits "blocked while no named operation ran".
- After a relink, the publication relay may reconcile and drop issued grants, so `issuePublication` mints a new ordinal and changes `assertedKeyOf`. That forces one slow sync per station.
- Head-of-line blocking: board streams (up to 32 MB) and views (up to 16 MB) share the interactive SSH connection with the 5 s unary RPCs.
- `boards.present` is a 10 s liveness heartbeat (TTL 30 s) and was left as is.
- Measurements: the devbox busy % and the 30-minute reconnect count can only be taken after Brian installs this build.
