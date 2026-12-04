ID: MEM-03
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# The snapshot carries each Tendy's standing

**Why**: `memory.snapshot` says each Tendy's role, state, branch and changed paths, but not the line it says its work stands at (`tendy.standing`), which a toolkit cannot read: `RosterEntry` has no standing (packages/tend/src/ports.ts:15).

**What**: the standing on the roster entry a toolkit reads, and in the snapshot beside each Tendy. A change to ports, the daemon's roster and the fake garden, checked by the contract.

## Comments
