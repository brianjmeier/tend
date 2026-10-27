# UPK-184 — A person's or a station's message held behind a turn waits through a rest and goes when the session wakes

ID: UPK-184
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

Report 159 (R-276; report 139, R-249, the same line): the daemon put sess-ec5199eb-7fca to rest and logged "1 held message(s) … were dropped because it was put to rest." R-248 (UPK-162) sent held mail back to the mailbox on rest, but `letGo` in `apps/daemon/src/conversations/conversation-host.ts` still threw away every other held prompt. A person's held prompt and a station's held prompt carry `UNTOLD`, so nobody heard it was lost, and the log line did not say who had sent it.

## What

- `stopResting` keeps every held prompt that is not mail in the session's held queue. The resting snapshot shows it as queued, and `resumeHeld` sends it once the session is revived. No station prompt is defined as turn-scoped, so they all wait.
- The log is a note: `N held message(s) for "<id>" stay queued because it was put to rest; they go when it is revived (1 from the person, 1 from station "workers").` Mail keeps R-248's line and behaviour.
- A prompt that is still dropped (the program exited, or a steer the program never read) is reported with its sender kinds, e.g. `… were dropped because its agent program exited (1 mail).`
- Tests in `conversation-host.test.ts`: a person's held message and a station's held prompt both stay queued at rest and are each sent once after revive. The old test that expected a person's held words to vanish at rest now expects them to be sent once after waking. R-248's mail tests are unchanged apart from the sender suffix on the exit line.

## Comments

- Fixed in the commit that adds this ticket (`fix(daemon): a person's or a station's held message waits through a rest and goes when the session wakes`). Size: install.
