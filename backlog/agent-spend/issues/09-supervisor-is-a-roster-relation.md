ID: SPEND-09
Status: needs-triage
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# "Supervisor" is a relation the station records, not a role a brief gives

**Why**: On 2026-10-21 silver-stoat, wild-stork, fern-lynx and rosy-tapir were told in their briefs to act as supervisor, gate holder or phase lead. No code knew, so nothing limited them.

**What**: A supervisor is an entry in the station's roster, shown on the Lead's overview, and SPEND-03's mail reach reads it from there. Briefs stop assigning lead roles.

**How**: Build on the existing supervisor mail relation. This follows the rule that routing state lives in station state, never in a brief.

**Ref**: `examples/stations/brian/stations/workers/lib/supervisor-mail.ts`, `docs/agents/station-rules.md:101`

## Comments
