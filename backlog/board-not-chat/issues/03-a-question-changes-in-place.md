ID: BNC-03
Status: in-review
Type: task
Created: 2026-11-24
Blocked by: ruling 1; ruling 5 and ruling 9 shape it; BNC-02 (same files)
Spec: [A board, not a chat](../spec.md), built by [the plan](../plan.md) as ASK-2

# A question changes in place, says why, and says what it holds up

**Why**: In the recording an option was measured and withdrawn, and the chat then held two versions of one question; the stakes grew from one piece of work to two and nobody saw. An ask today can only be withdrawn and raised again with a new id, and has no line for what it holds up.

**What**: Every ask a Tendy raises has a key and a holds-up line. `messages.revise` changes the caller's open ask with that key in place, with a line saying what changed and why; `messages.ask` with a key already open is refused. The card shows the holds-up line, how long it has waited, and the last change. An answer to an earlier version is refused. The letter to the asker carries each change, so its transcript keeps the history.

**How it is proved**: a revised ask keeps its id and stands once on every board above, also across the link; a pick of a withdrawn option, or one sent for an earlier version, is refused; another Tendy cannot revise it. `apps/daemon/src/asks/index.test.ts`, `toolkits/messages/index.test.ts`, the ask codec's test, a test beside `apps/app/src/regions/ask-card.tsx`, one case through the link, and a demo.

**Ref**: `apps/daemon/src/asks/index.ts:71-85` (no revise), `toolkits/messages/index.ts:34` (a new id each time), `packages/protocol/src/ask.ts:55-65`, `apps/daemon/src/asks/index.ts:347-356` (trouble raised as an ask must give the new fields too).

## Comments

- 2026-11-28: Built on brian/night-asks. Every ask a Tendy raises has a key and a holds-up line; `messages.revise` changes the asker's own open ask in place (same id, new version, change line with when); `messages.ask` with a key already open is refused naming `messages.revise`; an answer names the version it read and one for an earlier version is refused in words saying what changed; the letter lists each change; card and Decision show the holds-up line and the last change; a change of options notifies again (ruling 9). Troubles code raises are not revisable. Kept and listed asks from before read as now.
