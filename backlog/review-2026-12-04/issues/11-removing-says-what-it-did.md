ID: REV-11
Status: done
Landed: c0da16c32c911ee8bb840d1287c208727f3b7c13
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# install's remove says what it did when the agent will not stop

**Why**: `remove` in `apps/install/src/index.ts` says "nothing was replaced" when the launch agent will not stop, but `remove` replaces nothing.

**What**: Words that say what remove left as it was.

**How it is proved**: The install test for an agent that will not stop.

**Ref**: Simplify pass, apps/install.

## Comments
