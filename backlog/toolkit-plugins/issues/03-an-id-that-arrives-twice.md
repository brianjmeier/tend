ID: PLUG-03
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: PLUG-01, and the first install being tested, and Brian's word (FD-R38)
Spec: [Sharing toolkits as plugins](../plan.md)

# An id that arrives twice refuses the newcomer, naming both

**Why**: After PLUG-01 two of a person's toolkits with one id refuse both. A plugin installed over an existing id should lose, not the toolkit already there. P2.

**What**: The one that was there keeps serving; the newcomer is refused naming both.

**How it is proved**: A test with a serving toolkit and a newcomer of the same id.

**Ref**: `apps/daemon/src/registry/index.ts`.

## Comments
