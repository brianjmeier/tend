ID: BNC-05
Status: ready-for-human
Type: task
Created: 2026-11-24
Blocked by: ruling 2; BNC-03
Spec: [A board, not a chat](../spec.md), built by [the plan](../plan.md) as ASK-4

# Words you write on a question reach the Tendy as your typed line

**Why**: An answer nobody offered ("this one now, and a ticket for the other") has no place: an agent's ask takes no words, and if it did, the words would be dropped from the letter and would never count as the person's word for Safety.

**What**: `messages.ask` and `messages.revise` say for each question whether it takes words. Words the person writes on a Tendy's question, on the card or in the composer, reach the asker as a line the person typed, answering that question. A pick stays Tend's letter.

**How it is proved**: an allow that cites the words stands, as one citing a composer line does; a pick cannot be cited; words reach a Tendy on another machine as typed. `apps/daemon/src/asks/index.test.ts`, the review's tests in `toolkits/safety-rules`, one case through the link.

**Ref**: `toolkits/messages/index.ts:38` (words off), `apps/daemon/src/asks/index.ts:368` (the letter drops words), `apps/daemon/src/turns/transcript.ts:242-251` and `toolkits/safety-rules/review.ts:223` (Safety reads typed person lines only).

## Comments
