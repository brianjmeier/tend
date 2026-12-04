ID: REV-20
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# The link lets go of a wire it lost, and a served call that throws answers

**Why**: The Effect 4 prototype of the link ([report](../evidence/effect-prototype-effect4.md)) found two things while it kept every test green. A wire the link loses (`lost` in `apps/daemon/src/link/index.ts`, around line 495) aborts its `ended` signal but, by the prototype's reading, never closes its outgoing side. And a synchronous throw in `served.call` is not turned into a failed answer.

**What**: Confirm each with a test that goes red on main, then fix it in plain TypeScript: the wire's outgoing side closed on every way a session ends, and a throw answered as a failure.

**How it is proved**: The two tests red on main and green after; the link's 61 tests unchanged.

## Comments
