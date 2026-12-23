ID: STATE-2
Status: backlog
Landed:
Type: task
Created: 2026-12-23
Project: state

# Text an earlier version deleted is cleared from the state file

**Why**: Tend overwrites what it deletes since STATE-1. Text deleted before that
stays in the free space of `state.db` until SQLite uses it again. Compacting
the live file at a start blocks it for seconds on a large file, and can fail
for lack of disk.

**What**: The first start of a newer build writes a compacted copy for going back.
Go on with that copy and keep the old file as the one to go back to, so no
extra time or space is needed.

**How to verify**: delete marked text in 0.0.25, update twice, and search the bytes: none is
left. End Tend at each step of the swap: the next start finds a whole file.
