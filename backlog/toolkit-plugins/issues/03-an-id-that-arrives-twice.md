ID: PLUG-03
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: PLUG-01, and the first install being tested, and Brian's word (FD-R38)
Spec: [Sharing toolkits as plugins](../plan.md)

# An id that arrives twice refuses the newcomer, naming both

**Why**: After PLUG-01 two of a person's toolkits with one id refuse both. A plugin installed over an existing id should lose, not the toolkit already there. P2.

**What**: At load, two entries with one id are both refused, naming both, on every start and every machine alike. At install, a plugin that brings an id already in the folder is refused before anything is written (PLUG-06), so a toolkit that works is never broken by a newcomer.

**How it is proved**: The same folder with two entries of one id gives the same refusal on a first load and on a later one with nothing kept.

**Ref**: `apps/daemon/src/registry/index.ts`.

## Comments

2026-11-28: built on `brian/night-plug`. `loadRegistry` takes the entries that served before; when two of yours share an id and exactly one of them served, it keeps serving and the newcomer is refused "has the id X, as <the one there> does, which serves already". When neither served (a fresh start) both are still refused, as PLUG-01 left it. Proved in `apps/daemon/src/loader/index.test.ts`.
2026-11-28: review fix: the history of what served is deleted, since it lived in one process and a restart or a linked machine answered differently. Both are refused at load, naming both, as PLUG-01 left it; the install half is PLUG-06's.
