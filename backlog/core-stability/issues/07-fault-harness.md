# CS-07 — Fault-injection harness for reconnect and restart

ID: CS-07
Status: ready-for-agent
Type: task
Created: 2026-09-09
Blocked by: [CS-03](03-connection-deadlines-and-states.md)
Spec: [Core stability](../spec.md)

## Problem

No test exercises a real socket drop end to end: supervisor tests use fakes,
none of the five hang scenarios has a test, version skew has only a fail-closed
test, the D037 cutover has a single happy path, and nothing proves the
`reconnecting` frame appears and clears. Recent fixes to reconnect and stream
pressure were verified by hand on Brian's machines.

## Outcome

A repeatable harness that drops, stalls, roams and restarts the pieces between
a client and a daemon and asserts what the person sees and what survives.

## Acceptance criteria

- [ ] An in-process mock transport for the channel client and the native line
  with `simulateDisconnect`, `stallHeaders`, `stallBody`, `dropHello` and
  `changeAddress`; reconnect tests assert the typed state sequence and that
  drafts, pending requests and terminal output survive (Zed
  `transport/mock.rs` pattern).
- [ ] A real-socket variant over a loopback SSH master or a Unix socket that
  kills the master, the forward and the daemon in turn and asserts the
  `reconnecting` frame appears and clears within the schedule.
- [ ] Cases for: newer and older remote build (CS-04), corrupt and newer state
  document (CS-05), TERM-ignoring child, unit restart with live children,
  relay refused and relay home-away, unauthenticated Worker socket expiry.
- [ ] A short smoke variant runs in CI; the long variant is what PERF-04 runs
  for hours.
- [ ] `tooling/verification/` documents the command and what each case
  proves.

## Open questions / prerequisites

The real-socket variant needs a Linux runner with sshd or a Unix-socket
stand-in; say which the CI job uses.

## Comments

2026-09-09 — Opened from the core stability audit.
