ID: PLUG-03
Status: in-review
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

2026-11-28: built on `brian/night-plug`. `loadRegistry` takes the entries that served before; when two of yours share an id and exactly one of them served, it keeps serving and the newcomer is refused "has the id X, as <the one there> does, which serves already". When neither served (a fresh start) both are still refused, as PLUG-01 left it. Proved in `apps/daemon/src/loader/index.test.ts`.
