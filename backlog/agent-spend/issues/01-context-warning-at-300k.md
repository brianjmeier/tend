ID: SPEND-01
Status: needs-info
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# A session past 300k tokens raises a warning to Brian and its Lead

**Why**: On 2026-10-21 zesty-jay worked at up to 1.03M tokens with one compaction and cost $179. Calls over 400k tokens were 7% of calls and 30% of the day's cost. Nobody saw it coming.

**What**: Once any session's context passes 300k tokens (Leads included), it shows in the over-ceiling band on its Lead's overview (SPEND-06) and puts a needs-you item in front of Brian. Brian ruled "300k as a warning not a cap", so it neither compacts nor stops the session.

**How**: Read the token count the session's glance already reports. Keep 300k in setup configuration, not core. Compaction today runs only on idle PRs sessions, by share of window; this ticket leaves that alone.

**Ref**: `packages/tend/src/handoff.ts:122`, `examples/stations/brian/lib/cold-compaction.ts`, `examples/stations/brian/stations/prs/lanes.ts:101`

## Open question

Should a hard compaction point sit above the warning (say 600k), or does compaction stay on today's share-of-window rule? Without one, zesty-jay's 1.03M run would only have warned.

## Comments
