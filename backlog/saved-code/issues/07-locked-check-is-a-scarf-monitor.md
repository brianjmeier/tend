ID: SC-07
Status: wontfix
Type: task
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# A locked check is a monitor the scarf gives each of its sprouts

**Why**: The herald's ready-PR check was the clearest "code decides, the model writes words" of 22 Oct. It lived as one Worker's monitor, and it was rebuilt by remove plus add 15 times.

**What**: A `check` record has the monitor contract, so locking it puts a monitor template in the kit. A sprout that wears the scarf gets it through `addMonitor`, and every monitor rule still applies (dry run at add, limits, pause after three errors).

**How**: Depends on TP-06 (replace a check and keep its data). Lock copies the bytes; the template carries `when`, `once` and `then`.

**Ref**: `examples/stations/brian/stations/workers/monitors/monitor-actions.ts:136-183`; `docs/worker-monitors.md`; TP-06, TP-10

**Now**: After TP-06.

**Toward Tendy**: The herald as a flow the PRs scarf ships (TP-10), with no session of its own.

## Comments

- 4 Dec: station app retired; a check is a listener in Gardens (`tendy.listen`); scarves and sprouts are gone.
