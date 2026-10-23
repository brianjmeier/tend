ID: TP-06
Status: needs-triage
Type: task
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# A monitor's check can be replaced without losing its state, and a check can fire on change

**Why**: The herald needed 15 adds and 5 removes to get its one monitor right: `setMonitor` only enables or disables, so every change was remove plus add, which wipes the announced-SHA state and would re-announce every PR. The status board hand-built a 15-minute timer that Tend ran every 30 seconds, drifted, and re-gathered 17 PRs on every wake whether anything had moved.

**What**: `setMonitor` accepts a new `source` and keeps `data`. A check may return `fingerprint`; the station fires only when it changes. Monitors a station owns are listable across its sessions by a session holding the TP-05 read grant.

**How**: The monitor record already stores `data` separately from source; replacing source is a write to the record and one compile. Fingerprint is a string compare before `then` runs. The cross-session list is `monitors.json` behind the grant.

**Ref**: `herald-notes.md` ("setMonitor only enables/disables", "Runner gotcha"); `status-board-log.md` entries 18:45 ("the suggested monitor check cannot fire") and 19:16 ("a monitor's clock and my refresh drift apart")

**Now**: Three changes to the Workers monitor action.

**Toward Tendy**: Monitors are how a scarf watches the world without a session awake; the herald becomes a flow the PRs scarf ships (TP-10).

## Comments
