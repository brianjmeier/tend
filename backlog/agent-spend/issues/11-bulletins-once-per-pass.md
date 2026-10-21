ID: SPEND-11
Status: needs-triage
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# A station's bulletins reach a session once per pass, not one turn each

**Why**: Stations sent $212 of mail on 2026-10-21. $122 was briefs, the work itself, which SPEND-04 covers. The other ~$88 was rest notices, talk-back, moved-in and other notices, each waking its own turn on a large context.

**What**: In one pass, a station bundles every bulletin it has for one session into a single message. Briefs stay separate.

**How**: Plain station code where the station already collects its sends. SPEND-02 is closed (steer revives a resting session), so every bulletin wakes a turn, which makes this a direct lever on mail cost.

**Ref**: `examples/stations/brian/stations/workers/lib/supervisor-mail.ts`, `examples/stations/brian/stations/prs/io.ts:259`

## Comments
