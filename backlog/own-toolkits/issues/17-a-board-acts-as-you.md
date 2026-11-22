ID: OWN-17
Status: needs-triage
Type: task
Created: 2026-11-22
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A board acts as you: a press runs a tool, and Tend knows it was you

**Why**: Today nothing an agent or a toolkit draws on a board can be pressed, and the only state a person controls is a setting declared in code. So a merge hold for a project, approving a plan, or sending an edited example back to an agent each need the terminal or a typed line. Brian, 22 November: "It has to be able to send tool calls, send context to the agent, trigger flows, all really generic and, important, should be know data that it was me."

**What**: A press on a board names a tool and an input and runs it with the person as the caller. Tend draws the press and shows what it runs, so a label cannot hide a call, and Safety can rest an allow on it. A Tendy makes a value on the spot that the person sets. A page may run scripts but acts as the person only through Tend's press. UI that proved itself is kept as a tool that draws, in a toolkit. No use is built into Tend: each is a toolkit using these.

**How**: Six blocks, PRESS-1 to PRESS-6 in the plan, and the example EX-6. PRESS-5 starts with a proof that a sealed frame reaches nothing outside itself, and stops if it does.

**Ref**: `packages/protocol/src/view.ts:11` (a press, and its `action` id that nothing answers), `packages/protocol/src/procedures.ts:316` (`boards.press`, declared and unanswered), `apps/app/src/regions/regions.tsx:710` (a drawn view shows its words only), `apps/daemon/src/compose.ts:714` (`tools.call` refuses anyone but a Tendy), `packages/tend/src/ports.ts:13` (the person as a caller), `toolkits/safety-rules/review.ts:16` (an allow cites a typed line).

## Comments

- 2026-11-22: written from Brian's rulings 20 to 26 in the spec. Open with him: how keeping a piece of UI reads beside "Lock layout" (ruling 26), and whether the Tendy that made a value may also set it.
