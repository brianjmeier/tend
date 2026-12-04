ID: REV-17
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# The relay's stop ends sessions still waiting to claim, and a woken relay counts bytes in flight

**Why**: Found by the relay's random walk (`apps/relay/src/core.walk.test.ts`) after its fix: `stop()` leaves sessions still waiting to claim open, and in-flight byte counts start at zero after a wake, so the bound is not held across a nap.

**What**: Both brought under the walk's invariants.

**How it is proved**: The walk checks bounds across hibernation and sessions after stop.

**Ref**: This branch.

## Comments
