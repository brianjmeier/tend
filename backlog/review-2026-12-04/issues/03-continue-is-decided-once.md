ID: REV-03
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# Whether Continue applies is decided once, by the daemon

**Why**: The app's `cutOff` (`apps/app/src/conversation/conversation.tsx`) reads `lastRead(hosting)?.interrupted` while the daemon's `carryRefusal` (`apps/daemon/src/tendies/index.ts`) reads `entry.interrupted`, so the press and `tendies.continue` can disagree. They may differ on purpose; a fix changes the wire, which the render-layer plan owns.

**What**: The daemon publishes whether Continue applies in the Tendy's view, and the app draws the press from it.

**How it is proved**: A test where the two sources disagree, at the daemon and in the app.

**Ref**: [Candidate 7](../evidence/architecture-candidates.md).

## Comments
