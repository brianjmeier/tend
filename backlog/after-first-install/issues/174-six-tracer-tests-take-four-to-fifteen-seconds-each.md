ID: AFTER-174
Status: todo
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# Six tracer tests take four to fifteen seconds each

**Why**: His rule of 29 Nov: a test is fast by nature, none over 2 seconds, and a slow one is fixed, never excused by load. Found on 1 Dec while timing the whole suite: four tests in `tests/tracer/machines.test.ts` take about 15 seconds each and two in `tests/tracer/placed.test.ts` about 4.2 seconds.

**What**: Each of the six runs under 2 seconds alone and still proves what it proved.

**How**: The four in `machines.test.ts` wait out the link's real ping (`PING_AFTER_MS`, 15 seconds, `apps/daemon/src/link/index.ts`): the link takes its clock as a required part already bound at the composition root, and the tests pass one they move by hand. The two in `placed.test.ts` are timed alone first to find what they wait on.
