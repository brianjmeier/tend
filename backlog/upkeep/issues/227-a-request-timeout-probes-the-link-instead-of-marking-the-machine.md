# UPK-227 — A request timeout probes the devbox's link instead of marking it "reconnecting"

ID: UPK-227
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-332 (report 198). On alpha.185 the devbox read "reconnecting" indefinitely while its snapshot stream stayed open. A timed-out station sync or activation (`remote-stations.ts`) or carry transfer (`remote-carries.ts`) called `supervisor.unreachable()`, which only did `setState("reconnecting")`. The supervisor's own stream loop never learned of it, so nothing checked the link, and only a newer snapshot revision or a stream redial set the machine back to connected. A quiet devbox stayed "reconnecting" as long as nothing changed on it, and every slow request under load marked it again.

## What

- The connection status belongs to the supervisor's link: the snapshot stream and its open and close. A request timing out does not change it.
- `RemoteMachineSupervisor.unreachable()` is replaced by `probe()`. With the stream open, the supervisor pings the remote daemon's `/v1/health` through the new `DaemonChannelClient.ping()`, which uses the client's existing health ping. If the link answers, nothing changes. If it does not, the supervisor closes the stream, and its normal loop redials it (reconnecting, then connected or failed). Probes are coalesced: one in flight per machine, at most one per backoff interval. While the machine is already disconnected or deploying, a probe does nothing.
- The callers keep their own retry. A timed-out sync or activation now reads as the station's "The last sync did not reach dev-brian; … will retry when dev-brian answers" instead of a machine state.
- Tests: supervisor (a) a request timeout with the link answering stays connected, with no new revision or redial; (b) an unanswered probe closes and redials the stream, the status goes reconnecting then connected, and `linkGeneration` advances exactly once; (c) eight concurrent timeouts send one probe. The channel client's `ping` answers true, false on a refused connection, and false at its deadline.

## Comments

Devbox daemon CPU (spec item 3), measured 18:57–19:15Z on pid 2242532, alpha.185, started 18:31:45Z:
- The main thread is runnable in 176 of 200 samples (82 % of a core over 10 s). No main-thread block over 1 s has been logged since the restart. All 22 blocks in the log are from before 18:31, and most name "the prs loop pass". This is steady work in small pieces, not one long block.
- The daemon hosts 47 `pi` children over 296 unix sockets. Over 10 s it read 83 MB (~8 MB/s) and wrote 41 MB (~4 MB/s). `state-document.json` (244 KB), its `.1` rotation and `state-parts/*` are rewritten continuously, and a prs-workers workspace removal was running.
- So it is not R-330's PRs pass: that is a hung await, and it no longer shows in the blocks. The likely cost is the session traffic of 47 hosted agents together with frequent state-document rewrites. Naming the frame needs a restart with `TEND_SAMPLE_MAIN_THREAD=1`. That was not done, because it would interrupt Brian's live devbox sessions. `perf` is refused (perf_event_paranoid 4). This is left for a follow-up report rather than fixed here.

The relay link came up 18 times between 18:31 and 19:10Z ("The relay link is up"), about once every 2 minutes. That is separate from the snapshot link this change fixes.

Landed in the commit carrying `R-332 · UPK-227`.
