ID: PLUG-26
Status: done
Type: bug
Created: 2026-12-06
Landed: f09b5e01d2
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Foundation first"

# A listener's call that Safety has not decided is never lost

**Why**: When Safety has not decided a listener's call within 45 s (`apps/daemon/src/gate/index.ts:8`), the listener gets `queued` (`apps/daemon/src/runtime/index.ts:307`). `queued` is not a refusal, so `watched` does not record it (`apps/daemon/src/listeners/index.ts:186`) and the run counts as worked (`:311-313`). Nothing replays the call and the Tendy is not told. Found by the check of 6 Dec.

**What**: A listener's call still undecided when Safety's wait ends is a failure of that run, in words naming the call, shown where a listener's failures are shown, and the Tendy hears it as it hears any listener failure.

**How**: In `watched` and `afterThen` (`apps/daemon/src/listeners/index.ts:180-190, 303-313`): record a `queued` answer whose condition waits on the gate (`condition.on.kind === "gate"`) beside refusals. Every other `queued` (an ask, a delivery, a held Tendy, a filing under way) is an ordinary answer and the run still counts as worked. Replaying the call once Safety decides is not wanted here: the next look decides afresh whether to make it again.

**How it is proved**: On the daemon's bench with a gate that never decides: the listener's run is a failure naming the call, kept and shown by `tendy.listeners`, and its Tendy is mailed as for a refusal (a written listener after its third failure in a row); a call queued on anything but the gate still counts as worked.

## Comments

- 2026-12-06: filed from the flows spec's foundation.
- 2026-12-06: landed. A listener call left `queued` on the gate fails the run as "waited on Safety for <call>: Safety did not decide it in time", kept on the listener's ran record and told to its Tendy; a call queued on anything else still counts as worked.
