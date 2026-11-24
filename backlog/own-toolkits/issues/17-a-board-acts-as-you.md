ID: OWN-17
Status: needs-triage
Type: task
Created: 2026-11-22
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A board acts as you: a press runs a tool, and Tend knows it was you

**Why**: Today nothing an agent or a toolkit draws on a board can be pressed, and the only state a person controls is a setting declared in code. So a merge hold for a project, approving a plan, or sending an edited example back to an agent each need the terminal or a typed line. Brian, 22 November: "It has to be able to send tool calls, send context to the agent, trigger flows, all really generic and, important, should be know data that it was me."

**What**: A press on a board names a tool and an input and runs it with the person as the caller. Tend draws the press and shows what it runs, so a label cannot hide a call, and Safety can rest an allow on it. A Tendy makes a value on the spot that the person sets. A page may run scripts but acts as the person only through Tend's press. UI that proved itself is kept as a tool that draws, in a toolkit. No use is built into Tend: each is a toolkit using these.

**How**: Seven blocks in four modules of the plan: PRESS-1 to PRESS-3, DRAW-1 and DRAW-2, VAL-1 and PAGE-1, and the example EX-6. PAGE-1 starts with a proof that a sealed frame reaches nothing outside itself, and stops if it does.

**Ref**: `packages/protocol/src/view.ts:11` (a press, and its `action` id that nothing answers), `packages/protocol/src/procedures.ts:316` (`boards.press`, declared and unanswered), `apps/app/src/regions/regions.tsx:710` (a drawn view shows its words only), `apps/daemon/src/compose.ts:714` (`tools.call` refuses anyone but a Tendy), `packages/tend/src/ports.ts:13` (the person as a caller), `toolkits/safety-rules/review.ts:16` (an allow cites a typed line).

## Comments

- 2026-11-22: written from Brian's rulings 20 to 26 in the spec. Rulings 31 and 33 settled the two points left open that day: one keeping gesture on the board, and a value's maker says who may set it.
- 2026-11-22: a review of the plan against the code found three things this ticket assumed and the code does not do. A person's call is judged by nobody today (`apps/daemon/src/runtime/index.ts:228`, `apps/daemon/src/gate/index.ts:364`, `toolkits/safety-rules/review.ts:184`). A press can be sent by anything that holds the app's credential, a file under the app's data folder, or by a linked machine speaking as the person (`apps/daemon/src/machines/far.ts:16`). No tool lets an agent draw a view (`toolkits/board/index.ts`). The plan now builds the last, makes a press match what was drawn, and left two questions for Brian: who judges a press, and how far that credential is kept from an agent.
- 2026-11-22: Brian ruled both (36 and 37 in the spec): a toolkit's supervisors judge a press and Safety's reviewer is not asked; Safety never lets a Tendy read the window's credential. PRESS-1 builds both.
- 2026-11-23: PRESS-1 and DRAW-1 are built, reviewed for security by an agent that did not build them, fixed, and on `main`. A press is run only if the board holds it now, a pressed line is never a typed one, and an agent draws a view with `board.draw`. Nothing in the app presses until PRESS-2.
- 2026-11-24: PRESS-2 and PRESS-3 are built, reviewed for security by an agent that did not build them, fixed, looked at on the page at desk and phone widths in light and dark, and on `main`. A press is drawn in a frame of Tend's with the call it runs written under its label, open fields are filled in place, and a press is the person's word only for the very call it ran. The demo is recorded.
