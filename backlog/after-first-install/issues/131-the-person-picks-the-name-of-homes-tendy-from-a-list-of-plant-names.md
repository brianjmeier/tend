ID: AFTER-131
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# The person picks the name of Home's Tendy from a list of plant names

**Why**: 30 Nov, on Home reading its default name "Tendy" as its role: "a plant name the user chooses from a list. We can choose randomly for now." The random draw is built with the agent texts (AFTER-114); the choosing is not.

**What**: Where Home's Tendy is renamed today, the person is offered the list of plant names the random draw uses and picks one; the name in use is marked. First run offers the same list when Home is started (it joins "First run hosted by Tendy" when that is built). Whether a name of his own outside the list stays possible is his to rule: bring it with the drawing.

**How it is proved**: A test through the page: the list shown is the list the draw uses, a pick renames Home's Tendy everywhere it is read (the sidebar, the bubble's head, a mail's header), and after a restart the picked name stands. Looked at headless at 1440 and 380 px, light and dark.

**Ref**: FD-R282. `packages/tend/src/ports.ts`, `apps/daemon/src/tendies/index.ts`; his ruling that pickers go before typed ids.

## Comments
- 30 Nov: a name a person gives is refused when it is "Tendy", the kind's own word (FD-R286); the picker's list is the 193 plant words Tend already draws from (`packages/protocol/src/plant-words.ts`).
