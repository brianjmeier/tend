ID: PLUG-28
Status: in-review
Type: feature
Created: 2026-12-08
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Foundation first"
Blocked by: PLUG-27

# Nested calls off the Tendy path reach Safety

**Why**: Once PLUG-27 admits a toolkit's nested calls through their outer call, Safety is the one fence. Three paths still pass it by. `tend.onMachine` (`packages/tend/src/tend.ts`, behind `tools.run`) runs a toolkit's tool on another machine as a bare toolkit hand: the receiver neither checks the call is the asking toolkit's own nor judges it as the Tendy that started it (`toolkits/pr/holder.ts`, `toolkits/tunnels/index.ts`, `tests/own/toolkits/upkeep/reports.ts`). A `toolkit` caller (a published read, `ended`, the toolkit's own hand) is admitted unconditionally, so a read's code can make a write. A person's press runs its tool's nested calls through `checker.check` directly, so the gate journal and the refused list never record them.

**What**: A nested call made on another machine is the asking toolkit's own and is judged on the receiver as the outer Tendy's act. A nested call from a published read is admitted only for a tool that only reads; other `toolkit`-caller nested calls go through Safety's judgement with a toolkit `madeBy`. A pressed tool's nested calls go through Safety's judgement as the person, so the journal and the refused list record them.

**How**:
- Carry `within`, the outer caller and `madeBy` over `tools.run`; the receiver refuses a call outside the asking toolkit and judges it through `judged.judge`.
- A published read opens its hand marked as a read; a nested write from it is refused in words.
- The person's tool path judges through `judged.judge` rather than `checker.check`.

**How it is proved**: daemon bench: `onMachine` with a call outside the asking toolkit is refused on the receiver; a supervisor refuses a remote call started by a Tendy; a published read's nested write is refused; a pressed tool's nested call shows in the gate journal.

**Ref**: final design for nested-call admission, ticket B. These gaps predate PLUG-27; it makes them the only way past Safety.

## Comments

- 2026-12-08: filed from the final design for nested-call admission.
