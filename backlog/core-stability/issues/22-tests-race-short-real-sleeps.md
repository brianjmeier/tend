# CS-22 — No test races its result against a short real sleep

ID: CS-22
Status: done
Type: bug
Created: 2026-09-23
Spec: [Core stability](../spec.md)
Difficulty: S
Model: Opus 5.5
Effort: high

## Problem

Some tests on main race the result they expect against a short real sleep,
and assume the real result arrives first. Under load it may not. PR #309
(the linear copy of #230) found and fixed two of these on its branch:
`process-groups` "a survivor is reported…" and `daemon-channel-client`
"ordinary RPC and view requests time out…". It listed more on main that
follow the same pattern but did not fail in its runs:

- `remote-contexts`: 100 ms
- `worker-home-fence`: 250 ms
- `worker-machine-enrollment`: 250 ms
- `machine-provisioner-adversarial` "a stale exact lock owner is recovered"
  (`apps/daemon/src/machines/machine-provisioner-adversarial.test.ts`): failed under shard load on
  PR #312's local CI, and passed 3 of 3 alone (see Comments)

## Outcome

No test in the suite depends on real time passing faster than the work it
waits for. Each waits on the event itself, or drives an injected clock only
to a sleep the code has actually registered, the pattern #309 uses.

## Acceptance criteria

- [x] A sweep lists every test that races a real sleep or a wall-clock
  deadline against the behavior it checks. Each one is fixed, or recorded
  with the reason it is safe.
- [x] The behavioral progress claim remains proved by an observed event or
  injected clock; short numeric wall-clock bounds may be removed under Brian's
  2026-09-24 ruling. No test-runner timeout is raised, and none of Brian's
  banned primitives are used (mock.module, spyOn/mock(), fake timers,
  toHaveBeenCalled*).
- [x] Brian's revised proof gate: one complete changed-file pass plus
  representative 20× stress under concurrent load. The literal all-files
  20× against four full shards is superseded; no runner timeout was raised.

## Comments

- 2026-09-23, from PR #312 (BD-05): the machines shard's `machine-provisioner-adversarial` test "a stale
  exact lock owner is recovered" failed once, and only under the full shard's load, in #312's local CI
  at 30fe71c5. It passed 3 of 3 in isolation on that branch, and it passed on main. #312 touches no
  file under `apps/`. It is not one of the known sandbox failures (root ignoring chmod, no systemd,
  the ssh/nvm login profile, git 2.43 grep order, macOS-only gate cases), so it joins this ticket's
  sweep list. Its root cause is not yet confirmed as a raced sleep: the sweep reads the test and either
  fixes it or records why it is safe.

- 2026-09-24 — Brian chose deterministic progress checks for the remaining
  250–500 ms liveness races. Replace each numeric race with an event or
  injected-clock sequence that proves the operation does not wait on the
  held work and proceeds after its release. The numeric deadline itself is
  not a product contract; the test-runner timeout is unchanged. This ruling
  supersedes the earlier literal reading of "no assertion weakened" for
  those bounds.

- 2026-09-25 — [#387](https://github.com/brianjmeier/tend/pull/387) merged
  the test changes. The final changed-file pass covered all 69 files:
  1,767 pass, 45 platform skips, 0 fail. Representative 20× groups passed
  3,800 and 1,120 cases; the loaded repeat passed 3,800, and native Linux
  process coverage passed 740. The complete record is in
  [current-main replay](../evidence/2026-09-24-cs22/current-main-replay.md).
  Its earlier [strict audit](../evidence/2026-09-24-cs22/strict-audit-proof.md)
  predates Brian's revised evidence gate and is historical, not an open
  acceptance criterion.
