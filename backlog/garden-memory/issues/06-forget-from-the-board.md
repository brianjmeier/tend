ID: MEM-06
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# The person forgets a memory from the board

**Why**: `memory.forget` takes the person's call, but the board's list `memory.near` has no press, and a memory kept on another machine is forgotten only there.

**What**: a press "Forget" on each row of `memory.near`, and `memory.forget` asking the machine that keeps it.

## Comments
