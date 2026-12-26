ID: QA-15
Status: backlog
Landed:
Type: task
Created: 2026-12-26
Project: self-testing

# The test of swapping a folder on a linked machine is fast by design

**Why**: The test that a linked machine's place always holds one whole folder
(`apps/daemon/src/machines/placer-real.test.ts`, "the far side swapping your
folder") looks at the place before every command of the swap. Each look
starts a subshell, a `find`, a `sort` and one `cat` per file. It takes 2 to 4
seconds at a machine load near 47, over the two-second rule and close to its
five-second limit.

**What**:

- A look starts no process, or the test looks only around the commands that
  change the place.
- It still sees every state another process could see.
- No limit is raised.

**How to verify**:

- The test takes under a second alone, and under two at a load of 50.
- With the swap written as a copy over the old folder, it fails.
