ID: SPEND-07
Status: needs-info
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# A session runs at most three delegated children at once

**Why**: Seven Opus slice planners started together at 19:55 on 2026-10-21, about $67, and the backup key ran out at 20:08 in the middle of them.

**What**: A delegating session runs at most three children mid-turn at once (Brian's ruling). A fourth start is queued and runs when one of the three rests; resting children don't count. Only Brian's press raises the cap.

**How**: Put the cap in admission, beside the model and repository policy. It is station state, not something a brief asks for.

**Ref**: `examples/stations/brian/stations/workers/lib/delegation-admission.ts:173`

## Open question

Does a raise last for that session's whole run, or only the next start? Lean: the whole run.

## Comments
