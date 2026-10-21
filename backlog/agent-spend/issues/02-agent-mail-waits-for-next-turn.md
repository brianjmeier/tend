ID: SPEND-02
Status: wontfix
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# Mail from an agent waits for the receiver's next turn instead of waking it

On hold: Brian leans "steer for everyone". If steer also revives resting sessions, close this ticket; SPEND-03 and SPEND-11 then carry mail cost.

**Why**: On 2026-10-21, 900 mails woke 900 turns, mostly in sessions holding 200k–1M tokens. rosy-tapir's 58 messages to zesty-jay cost $117 to receive, and many only acknowledged something.

**What**: Agent-to-agent mail is delivered as queued by default and never revives a resting session. Mail from a person or a station press keeps today's behavior.

**How**: The transport decides the delivery, not the skill's prose. Drop `delivery: "steer", when: "now"` from the Lead skill text so agents stop asking for it.

**Ref**: `examples/stations/brian/lib/lead.ts:247`, `examples/stations/brian/lib/lead.ts:249`

## Open question

Does "steer for everyone" include reviving a resting session, or only reaching a session mid-turn?

## Comments

2026-10-21, Brian: steer for everyone, and yes, steer revives a resting session. Closed. Mail cost is carried by SPEND-03 (reach), SPEND-11 (bulletins once per pass) and SPEND-01 (compaction at 600k).
