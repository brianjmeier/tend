ID: AFTER-88
Status: needs-triage
Status was: todo
Type: chore
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# The linked-pair tests run on a fake pipe and the fake world, with no real-time pace

**Why**: `apps/daemon/src/compose.test.ts` went from 487 s to 66 s on `brian/night-fastcompose` (AFTER-81) by leaping a test clock over the real one. The linked-pair tests keep real sockets and real files, so each leapt second is given 25 ms of real time for the work its timers start. That is a tuned wall-clock number: it held in six runs at loads 10 to 37, but it is the kind of wait the rule on tests forbids (FD-R186).

**What**: The pair's two daemons talk over a fake pipe and run on the fake world with one manual clock, and the test's calls reach them in process, so a test steps time until a stated thing is true and nothing waits on the wall clock. `PACE_MS` and the leaping clock go. No seam is added to production for the tests alone.

**How it is proved**: The file passes with `--timeout=2000` many times in a row beside another heavy run; no test or hook reads the wall clock.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-fastcompose-VERDICTS.md`, finding 3 (about 300 to 500 lines). FD-R199.

## Comments
2026-11-29: filed from the isolated review of the fast compose tests. Brian is asked whether this comes before or after the branch lands.
