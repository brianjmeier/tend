ID: REV-19
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# Model the link's at-most-once calls and the Home move's liveness

**Why**: `apps/daemon/src/tendies/home-rule.test.ts` already explores every order of the Home move to depth 6-7 (safety). Not checked: liveness (a move always finishes once machines stay up) and the link's rule that each call id runs at most once across reconnects. Java is on the machines, so TLA+ with TLC is available without adding to the suite.

**What**: A TLA+ spec for each beside its module, with how to run TLC, and a note of which code each action mirrors.

**How it is proved**: TLC finds no violation at the stated bounds, and finds one on a deliberately broken variant.

**Ref**: [Verification, items 12-13](../evidence/verification-opportunities.md).

## Comments
