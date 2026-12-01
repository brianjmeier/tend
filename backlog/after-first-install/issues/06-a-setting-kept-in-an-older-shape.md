ID: AFTER-06
Status: done
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: SAFE-02
Spec: [After the first install](../spec.md)

# A setting kept in an older shape is read in one declared place

**Why**: Two toolkits now read an old kept shape by hand: Safety decisions with a bare end time (FD-R34) and, once SAFE-02 is built, Safety rules kept as one object. A `reads` step on a setting's declaration was refused while only one needed it.

**What**: When SAFE-02 lands, decide whether the two hand-written reads justify one declared step, and build it only then.

**How it is proved**: Both old shapes read through the same declared step, or a line here saying why not.

**Ref**: `toolkits/safety-rules/decisions.ts` (`untilOf`), `packages/tend/src/declare.ts` (`SettingDecl`).

## Comments
- 2026-11-28: decided not to build. The two old reads are one line each and of different grain (a bare end time inside a decision; the rules object read as one row), while a declared step would be a required field on 43 declarations plus a call in settings: larger than what it replaces.
- 2026-11-28 (review fixes): built after all, once Safety's rules had to show their older object as rows in Settings. A list setting's declaration may name `older`, a function that reads a value kept before it was a list as its items (`SettingDecl` is a union: only a declaration with an older shape carries the field, so the other 43 say nothing). Settings reads it at the one place it decodes a kept value (`walked` in `apps/daemon/src/settings`), and such a value replaces what is above it, as it did before it was a list, until it is saved again. Safety's rules use it (`olderRows`); the decisions' bare end time stays in its own decoder, since it is a field inside an item, not the shape of the whole value.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
