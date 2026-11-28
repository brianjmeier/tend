ID: BNC-10
Status: in-review
Type: task
Created: 2026-11-24
Blocked by: ruling 3; BNC-07 (same rows)
Spec: [A board, not a chat](../spec.md), built by [the plan](../plan.md) as SAY-1

# "Say…" on a Tendy's line sends your typed line without opening its transcript

**Why**: "Stop", "reverse that", "while you are there, also…" have no row to hang on. On a board with no conversation the only typed channel is the board's own Tendy's chat, which is the transcript again and reaches only that Tendy.

**What**: each Tendy's line in a list of Tendies, and the board's Tendy, offer "Say…", a one-line field Tend draws that sends what the composer sends. No transcript opens.

**How it is proved**: a line sent from a row reaches the Tendy as typed and an allow that cites it stands; it arrives typed on another machine; no view an agent draws can make the field. A test beside `apps/app/src/regions/regions.tsx`, `packages/view/src/fill.test.ts`, one case through the socket in `apps/daemon/src/compose.test.ts`, and a demo.

**Ref**: `packages/protocol/src/transcript.ts:54` (typed or pressed), `apps/app/src/board/board.tsx:142-146` (the board's Tendy's chat), decision R8 (a press reaches only its own machine).

## Comments
- 2026-11-28: Built on brian/night-say. Each Tendy's card in a list (Home's Growing here, a lead's Working here, any Plot) and the board's own Tendy in the board's head offer Say…, a one-line field Tend draws that sends the composer's own tendies.say with no files, so the line is typed; the row says Sent to …, or that it waits for the link, or the refusal whole with the words kept. The side tree and the old layout's line rows are left alone.
