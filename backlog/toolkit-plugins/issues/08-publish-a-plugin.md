ID: PLUG-08
Status: needs-triage
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: PLUG-05
Spec: [Sharing toolkits as plugins](../plan.md)

# Saving a way of working can end by writing its `plugin.json`

**Why**: PL-4. What a person saved should be ready to hand to someone else.

**What**: The `saving` flow can write a `plugin.json` beside what it saved; the examples in `tests/own/` get one.

**How it is proved**: The examples folder installs as a plugin.

**Ref**: `toolkits/saving/index.ts`, `tests/own/`.

## Comments
