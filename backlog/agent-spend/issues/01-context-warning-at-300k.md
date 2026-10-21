ID: SPEND-01
Status: needs-triage
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# A session warns at 300k tokens and is compacted at 600k

**Why**: On 2026-10-21 zesty-jay worked at up to 1.03M tokens with one compaction and cost $179. Calls over 400k tokens were 7% of calls and 30% of the day's cost. Nobody saw it coming.

**What**: Brian's rulings: "300k as a warning not a cap", and "let's put compaction on 600k". Past 300k, a session (Leads included) shows in the over-ceiling band on its Lead's overview (SPEND-06) and puts a needs-you item in front of Brian. Past 600k, the station compacts it between turns, whether it is working or resting.

**How**: Read the token count the session's glance already reports. Add a token floor beside `compactFromPercent` and call it from Workers, Backlog and the Leads, not only from idle PRs sessions. Both numbers live in setup configuration, not core: one number for every model, unless Brian asks for it to cap the share-of-window rule instead.

**Ref**: `packages/tend/src/handoff.ts:122`, `examples/stations/brian/lib/cold-compaction.ts`, `examples/stations/brian/stations/prs/lanes.ts:101`

## Comments
