ID: SPEND-06
Status: needs-triage
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# A Lead can watch each Worker's context size and spend

**Why**: On 2026-10-21 the Lead could watch only a Worker's state and whether it was done, so the 1M-token context and the acknowledgement loop went unreported until both $400 keys ran out.

**What**: Workers and PRs publish `context` and `spend` as watched facts, and the Lead's overview shows both on each row.

**How**: Watched facts take named values, so publish bands such as small, large and over-ceiling (SPEND-01's 300k), not raw numbers. Spend comes from Pi's per-call `usage.cost.total`.

**Ref**: `examples/stations/brian/lib/lead-watch.ts`, `examples/stations/brian/stations/workers/lead.ts:52`

## Comments
