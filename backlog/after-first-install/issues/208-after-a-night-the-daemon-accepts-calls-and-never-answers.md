ID: AFTER-208
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# After a night the daemon accepts calls and never answers

**Why**

On 2 Dec, after about 14 hours running and a night of the machine
sleeping, the installed daemon (0.1.28) accepted every call from the
window and answered none. The window stayed empty (AFTER-198 makes it
say so). A sample of the process showed its main thread waiting for
events and doing nothing. Restarting the daemon and reopening the window
cleared it.

AFTER-198 makes the window speak. This ticket is the cause.

**What**

A daemon that has run through a night of sleep answers the next call.

**How**

Not established. The sample is kept beside the worktrees
(`daemon-hang-2026-12-02-sample.txt`); the daemon's own log was not
read, since it is the installed app's data. First step: with the owner's
word, read that log for the hour before 06:40, and try to reproduce on a
scratch daemon by putting the machine to sleep under it.

**How it is proved**

A scratch daemon that sleeps and wakes answers `settings.listHere` at
once, on the bench that reproduced the hang.
