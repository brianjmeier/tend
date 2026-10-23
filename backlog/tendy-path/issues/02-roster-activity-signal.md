ID: TP-02
Status: needs-triage
Type: task
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# The roster says when a session last turned, last got mail and last pushed, and what it waits on

**Why**: The status board nearly put "the herald is asleep, posted nothing" in front of Brian. The roster's `lastChangedAt` had frozen at creation time and the transcript file's mtime lies when a session changes program. The only field that matched reality was the mail revision and its timestamp.

**What**: Each roster entry carries `lastTurnAt`, `lastMailAt`, `lastPushAt` (from the session's checkout) and a `waitingOn` of `person`, `service` or `nothing`, kept by the station, not derived by readers. `inspect` and the Workers view show them.

**How**: The daemon already sees every turn and every mail; the push time comes from the workspace's git reflog on the session's branch at turn end. `waitingOn` is `person` when an ask is open, `service` when a lease or monitor wait is recorded, else `nothing`. No model involved.

**Ref**: `status-board-log.md` entries 18:45 ("inspect state and activity disagree"), 19:36 ("the one where I nearly cried wolf"), 19:47

**Now**: Three timestamps and one word on the worker row.

**Toward Tendy**: Sprout rows and cards on Tendy's board read these fields; "needs you" versus "waiting on Pantry" stops being a guess.

## Comments
