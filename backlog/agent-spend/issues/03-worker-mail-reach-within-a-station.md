ID: SPEND-03
Status: needs-triage
Type: task
Created: 2026-10-21
Blocked by: MR-01
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# Within its station, a Worker can mail only its supervisor, its own children and its station's Lead

**Why**: $231 of mail on 2026-10-21 flowed between ordinary sessions, and the day's costliest supervision chain ran between peers Brian could not see. MR-01 (shared-ref reach) stops cross-station mail such as rosy-tapir (PRs) to zesty-jay (Workers), but two Workers on one station still share a ref, so silver-stoat to zesty-jay stays open. Brian ruled a PRs worker never supervises a Workers worker.

**What**: Workers and PRs return `"granted"` from `mail()`, with grants for exactly the supervisor, the session's children and the station's Lead. Anything else goes through a station action. Agent policy decision 9 ("any worker can message any worker") is amended to match.

**How**: The `mail()` seam exists and no station uses it. Read supervisor and children from the roster (SPEND-09), never from anything an agent says.

**Ref**: `packages/tend/src/station-config.ts:177`, `backlog/mail-reach/issues/01-send-reach-by-shared-ref.md`, `docs/adr/2026-09-30-agent-policy.md:343`

## Comments
