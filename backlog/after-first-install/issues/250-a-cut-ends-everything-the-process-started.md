ID: AFTER-250
Status: ready-for-agent
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A cut ends everything the process started

**Why**: `processes.run` signals only the process it started. git does not pass a stop on to its network helper, so a fetch cut while its remote hangs leaves the helper (and the credential helper it started) running until its connection times out. The second review of the backlog board proved it with a local helper that never answers (git 2.50.1). The same holds for anything else `run` starts that starts something of its own.

**What**: When a run is cut, everything it started ends with it.

**How**: Lean: `run` starts its child as the leader of its own process group and signals the group, the way `group` already does for programs in the same file (`packages/world/src/real.ts`). It changes how every `git`, `gh`, `ssh` and `psql` the daemon runs is started, so it gets its own independent review. A second, smaller help: git's own low-speed limit among the daemon's switches, so a transfer that stalls ends itself.

**How it is proved**: A test on real processes: a parent that starts a child that ignores the stop, cut, leaves neither running. The contract clause on an aborted run still passes unchanged.

- 3 Dec, 00:24 (FD-R512): filed, not built.
