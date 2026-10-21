ID: SPEND-04
Status: needs-triage
Type: bug
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# A brief already delivered at the same head is not delivered again

**Why**: On 2026-10-21 "Fix PR #3825 at head f7f3430" went out four times in an hour (03:52, 04:15, 04:35, 04:53), and #3889 at 0a9f0d2 also four times. The seven THE-6124 slice planners got their brief again at 20:23. Each resend restarts a whole investigation.

**What**: Why the fix lane restarts at an unchanged head, and the fix: briefs keyed by lane, PR and head, so a resend at the same head is dropped. The same applies to delegated briefs on Workers.

**How**: The push continuation builds its request id from `io.now()`, so no two sends ever match. Key it by assignment and head instead.

**Ref**: `examples/stations/brian/stations/prs/store.ts:1207`, `examples/stations/brian/stations/prs/lanes.ts:268`, `examples/stations/brian/stations/workers/lib/delegate-requests.ts`

## Comments
