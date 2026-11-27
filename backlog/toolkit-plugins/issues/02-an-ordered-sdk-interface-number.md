ID: PLUG-02
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [Sharing toolkits as plugins](../plan.md)

# The SDK has an ordered interface number a toolkit can name

**Why**: A toolkit written for another version of the SDK loads and fails when it is called. P1.

**What**: One number raised only when the interface changes in a way a toolkit can notice. A toolkit may say which it was written for; one written for a newer number is refused in words at load.

**How it is proved**: A toolkit naming a newer number is refused by name and the rest serve.

**Ref**: `KIT_VERSION` is the precedent; `backlog/toolkit-plugins/map.md`.

## Comments
