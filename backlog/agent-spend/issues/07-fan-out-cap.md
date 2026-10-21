ID: SPEND-07
Status: needs-triage
Type: task
Created: 2026-10-21
Blocked by: SPEND-10
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# Safety holds back wide fan-out unless Brian asked for it

**Why**: Seven Opus slice planners started together at 19:55 on 2026-10-21, about $67, and the backup key ran out at 20:08 in the middle of them. Brian ruled out a fixed cap: "make it something Safety handles dynamically. Safety tries to prevent fan out but I can just ask for it and it will be allowed."

**What**: Safety judges each delegated start knowing how many children the delegating session already runs. By default it refuses a start that widens fan-out. It allows the start when Brian's go asked for that fan-out ("run all seven planners"), read from the grant SPEND-10 carries down the delegation. A refusal says what Brian could ask for. There is no fixed number in admission.

**How**: Safety's checker gets the delegating session's running children and its grant chain as input (the same chain SPEND-10 adds). Judging stays in Safety's station code; Tend core only supplies the facts.

**Ref**: `examples/stations/brian/stations/safety/station.ts`, `docs/adr/2026-10-09-permission-gate.md`, `examples/stations/brian/stations/workers/lib/delegation-admission.ts:173`

## Comments
