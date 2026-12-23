ID: LINK-13
Status: backlog
Landed:
Type: bug
Created: 2026-12-23
Project: machines

# A script that hangs on a linked machine does not hold up the next

**Why**: `run` in `packages/pipe/src/ssh.ts` has no deadline. Your folder is sent to a
machine one send at a time, so a remote script that hangs while its ssh stays
up holds every later send. The rule that ends a silent upload does not help:
these scripts say nothing until they are done, also when they work.

**Trigger**: a machine's folder stops updating while its link is up, or another change
makes a queue wait on `run`.

**What**: A remote script that hangs ends, and the next send goes on. One that is only
slow, such as unpacking a build on a busy machine, is not cut.

**How to verify**: make the script that unpacks your folder hang, then save the folder
again: the second save reaches the machine without a restart.
