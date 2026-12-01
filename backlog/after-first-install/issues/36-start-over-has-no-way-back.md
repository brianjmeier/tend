ID: AFTER-36
Status: done
Type: improvement
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# Start over acts at once and nothing brings the conversation back

**Why**: The look of the head strip (28 Nov): from ⋯, Archive acts at once and leaves a notice with Restore; Start over acts at once and leaves nothing. It did the same from its menu before the strip, so this is older than FRAME-26, but ⋯ now puts it one press from Rename.

**What**: Open: either Start over leaves a notice with a way back for a while, as Archive does, or it asks first. Which is his to say; the first needs the daemon to keep what was started over.

**How it is proved**: His ruling, then: a page test that Start over can be taken back, or that it does nothing until confirmed.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye6-REPORT.md`, item 5 and "Other things seen"; `apps/app/src/descriptions/parts/head/head.tsx`.

## Comments
2026-11-28: left as built in the head strip's fixes (FD-R117).
2026-11-28: **Ruled (28 Nov)**: "A notice with a way back" (FD-R120): it acts at once and a notice offers to bring the conversation back for a while, as Archive does.
2026-11-29: built on brian/night-startover: Start over leaves "<name> started over in a new conversation." with ↺ "Bring back the earlier conversation" in the strip for as long as Archive's Restore stays; tendies.bringBack resumes the session set aside and cuts the start over from the transcript, refused once something is said in the new one.
2026-11-29: review fixes: the press is offered only when the daemon set the conversation aside (an older linked daemon is offered none); what is set aside is one map, dropped on relaunch, archive and bring back; words that wait refuse it in one sentence; go-back's divider reads "Went back to an earlier point in the conversation".
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
