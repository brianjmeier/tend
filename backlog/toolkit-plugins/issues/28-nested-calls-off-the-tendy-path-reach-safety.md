ID: PLUG-28
Status: done
Landed: f906b9b778
Type: feature
Created: 2026-12-08
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Foundation first"
Blocked by: PLUG-27

# Nested calls off the Tendy path reach Safety

**Why**: Once PLUG-27 admits a toolkit's nested calls through their outer call, Safety is the one fence. Three paths still pass it by. `tend.onMachine` (`packages/tend/src/tend.ts`, behind `tools.run`) runs a toolkit's tool on another machine as a bare toolkit hand: nobody judges it as the Tendy that started it (`toolkits/pr/holder.ts`, `toolkits/tunnels/index.ts`, `tests/own/toolkits/upkeep/reports.ts`). A `toolkit` caller (a published read, `ended`, the toolkit's own hand) is admitted and allowed unconditionally, since `judgedAs` names nobody for it, so a read's code can make a write. A person's press runs its tool's nested calls through `checker.check` directly, so the gate journal and the refused list never record them.

**What**: A call a toolkit's own code makes with no Tendy behind it is judged by Safety as made by that toolkit, in the garden its hand acts for, and its refusal is listed under the toolkit's name. A toolkit's tool run on another machine is judged by the sending daemon before it asks, as the outer caller (the Tendy whose call it runs in, or the toolkit); the receiving machine only checks that the call is one of the asking toolkit's own tools. A person's call, a press's nested calls included, goes through Safety's judgement like every other, so the journal and the refused list record it.

**How**:
- `MadeBy` gains `{ kind: "toolkit", toolkit }`. Every toolkit hand (published reads, `ended`, a tool run here for another machine) opens with it. `judgedAs` names the subject and how a refusal is listed: the Tendy itself, the person on a pressed board, or the toolkit in its hand's garden; `RefusedCall` carries that as `by`.
- safety-rules: a call left to judgment that a toolkit's code makes is allowed, since no Tendy made it for a reviewer to judge; a rule's deny still refuses it. The refused list titles it by the toolkit's id, and a press's by "You, on <name>'s board".
- `tools.run` carries `within`, the asking toolkit. The sender judges the act through `judged.judge` before asking; the receiver refuses a call outside `within` in words and runs it in the toolkit's hand. The SDK no longer checks it on the sending side: the receiver owns that rule.
- The runtime's person branch (`checker.check` directly) is gone: a person's call is judged through `judged.judge`, which records it.
- The daemon keeps refused calls under a new state key, `gate/refusals`, since each now names `by`.

**How it is proved**: contract tests on the fake garden and the daemon bench: a published read's call is judged as made by the toolkit that reads and its refusal is listed under the toolkit's name; a supervisor refuses a remote call started by a Tendy before the machine is asked; a remote call runs once Safety allows it; the machine asked to run another toolkit's tool refuses it; a pressed tool's call that a supervisor refuses is listed as the person's. Daemon tests: the receiver's refusal of a call outside `within`; a pressed tool's call kept in the journal as the person's; real safety-rules deny a toolkit's own call and list it on Home under the toolkit's name, while one left to judgment runs with no reviewer started.

**Ref**: final design for nested-call admission, ticket B. These gaps predate PLUG-27; it makes them the only way past Safety.

## Rulings

Owner, 8 Dec:

1. A toolkit caller's nested call (published reads, `ended`, the toolkit's own hand: code with no Tendy behind it) is judged by Safety under a new `toolkit` kind of `MadeBy`, naming the toolkit. Safety judges and records it by the toolkit's name.
2. A remote `tools.run`: the sending daemon judges the act through Safety as the outer caller (the Tendy, or the toolkit kind) before sending; the receiver only checks the call is one of the asking toolkit's own tools, and refuses otherwise.

## Comments

- 2026-12-08: filed from the final design for nested-call admission.
- 2026-12-08: held for the owner's ruling before building; PLUG-27 landed without it. Two points the design does not settle:
  1. A nested call by a `toolkit` caller (other than a published read) "goes through `judged.judge` with a toolkit `madeBy`": `MadeBy` has no toolkit kind, and `judgedAs` (`packages/tend/src/ports.ts`) gives no subject for a `toolkit` caller, so the checker allows it with no supervisor asked. Whose supervisors judge it (the garden's Tendy, the root, none but the journal), and is a new `MadeBy` kind wanted?
  2. Judging a remote `tools.run` "as the outer Tendy's act" on the receiver: a Tendy's own-call judgement queues behind its turn (`queued` in `apps/daemon/src/gate/index.ts`), and the Tendy's turns run on its own machine, not the receiver's. Should the receiver judge it directly (as a listener's call is), or should the sending daemon judge it before it asks, and only `within` be checked on the receiver?
- 2026-12-09: ruled (above) and built. The supervisors that judge a toolkit's call are those over the garden its hand acts for. The published-read "hand marked as a read" of the first design is not built: ruling 1 judges a read's calls like every toolkit call. A train edge's steps, once something runs them, are admitted against the drawer's picks: PLUG-29.
- 2026-12-09: landed. Tests that asserted the old paths now assert the new: a published read's call in a toolkit hand is judged (listeners), the person's own call is in the journal as allowed (runtime), the sending side no longer refuses another toolkit's tool before asking (the receiver does), and a toolkit's ended hook's calls are heard by the supervisors over its garden.
