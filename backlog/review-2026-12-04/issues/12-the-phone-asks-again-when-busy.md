ID: REV-12
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# The phone asks again when the door says busy

**Why**: The door answers `busy` past 16 requests (`DOOR_REQUESTS`, `packages/protocol/src/phone.ts`), and nothing in `packages/client` or the app asks again. Closed PR candidate #550 retried after 250 ms, 1 s and 4 s.

**What**: The relay client asks again on busy, on the injected clock, copied on purpose from #550's branch.

**How it is proved**: A client test on the manual clock.

**Ref**: [PR #550 assessment](../evidence/pr-modernize.md).

## Comments
