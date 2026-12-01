ID: AFTER-26
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# A line typed to a Tendy is never lost without a word

**Why**: In the fourth look by eye a line typed to a running Tendy stayed "pending" in the page, the composer said "Choose a program" although the Tendy's program was running, and a reload made the line vanish. The daemon never recorded it and logged nothing. The machine was under load from a whole test run at the time.

**What**: Find how the page can hold a pending line that the daemon never hears of, and how the composer can say "Choose a program" for a Tendy whose program runs. After: a line that did not reach the daemon says so in words and stays in the box to send again, and it survives a reload or says it was not sent.

**How it is proved**: A test that drops the page's link while a line is being sent, then brings it back: the line arrives once, or the composer holds it and says it was not sent.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye4-REPORT.md`, "Other things that looked wrong"; `apps/app/src/conversation/`, `apps/app/src/answers.ts`, the delivery retry ladder.

## Comments
- 2026-11-28: built on brian/night-lostline: the route press says Reading the program…, keeps the last program when a read fails, or says The program could not be read; each try of a send waits at most 10 s on the ladder; lines not landed are kept per Tendy and come back after a reload as Not delivered.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
