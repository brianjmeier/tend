ID: AFTER-251
Status: ready-for-agent
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A test of the idle stream waits fifteen real seconds

**Why**: `packages/world/src/world.test.ts:250`, "a stream that says nothing for longer than Bun's ten idle seconds…", takes 15,003 ms on every run. No test may take over 2 s. Seen by the second review of the backlog board on 3 Dec; it is on main and not from that slice.

**What**: What that test proves (a stream idle past Bun's idle limit is not cut) is proved in under 2 s.

**How**: Lean: if the idle limit can be named where the stream is opened, the test names a short one. If it is Bun's own and cannot be set, say so on this ticket and bring him the choice before moving the test anywhere.

**How it is proved**: The test's own time, alone and in the whole file, under 2 s.

- 3 Dec, 00:24 (FD-R511): filed, not built.
- 3 Dec, 01:29: the board's builder read it: the test sleeps through Bun's real idle limit, which is Bun's own. So the lean's first half does not hold as written; whoever takes this says whether the limit can be set where the stream is opened.
