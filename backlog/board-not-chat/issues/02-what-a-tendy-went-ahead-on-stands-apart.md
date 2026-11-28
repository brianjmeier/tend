ID: BNC-02
Status: in-review
Type: task
Created: 2026-11-24
Blocked by: none
Spec: [A board, not a chat](../spec.md), built by [the plan](../plan.md) as ASK-1

# Needs you shows what a Tendy went ahead on apart from what blocks it

**Why**: In the recording, choices the agent made alone ("I decided…") scrolled away. An ask that waits on an assumption already is such a choice, offered for keeping or reversing, but Needs you draws it like a question that blocks.

**What**: Needs you draws asks that wait on an assumption after the ones that block, under "Went ahead on: <the assumption>", and its heading counts the two apart. No new field.

**How it is proved**: a board with one of each shows the blocking one first and the other under its assumption; answering either settles it as now. `packages/view/src/fill.test.ts`, a test beside `apps/app/src/regions/regions.tsx`, and a demo.

**Ref**: `packages/protocol/src/ask.ts:24` (the wait), `toolkits/messages/index.ts:20-23`, `packages/view/src/fill.ts:222` (the asks a board shows).

## Comments
2026-11-28: built on brian/night-waits: Needs you draws asks that block first, then each ask a Tendy went ahead on under "Went ahead on: <assumption>"; the heading counts the blocking ones and says "N went ahead" apart (AskView carries wentAheadOn; no new field on the ask).
