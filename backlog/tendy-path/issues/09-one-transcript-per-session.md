ID: TP-09
Status: needs-triage
Type: bug
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# A session has one transcript path whatever program runs it

**Why**: At 19:44 on 22 Oct five Workers were switched from pi to Claude Code. Their `session.jsonl` froze, their live transcript moved to `~/.claude/projects/<workspace>/`, `inspect` kept saying nothing, and the status board drew a stale board for 90 minutes showing answered questions as open.

**What**: The daemon owns the transcript location per session; a program switch writes to the same place or the roster says where the live transcript is and since when. `sessions_transcript` always returns the live one.

**How**: The program adapter already knows where it writes; record it on the session at switch time and route the transcript read through it.

**Ref**: `status-board-log.md` entry 21:21 ("a program switch moves the transcript, and nothing says so")

**Now**: A field on the session record and a route in the transcript read.

**Toward Tendy**: Sprouts change program freely (a cheap model for a watch, a strong one for a fix); their conversation must stay one thing Tendy can open.

## Comments
