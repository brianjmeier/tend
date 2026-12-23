ID: BOARD-2
Status: backlog
Landed:
Type: bug
Created: 2026-12-23
Project: boards

# Home does not bring Resources up for a machine that is only waking

**Why**: Home shows Resources by itself when a connected machine cannot be
read. After a sleep a link can take longer than the 10 seconds after which
`use-resources.ts` calls a machine slow, so the list appears and goes again as
soon as the machine answers.

**What**: A machine brings the list up only when it still cannot be read after
the link has had time to come back. Where the list already shows, the machine
is called slow after 10 seconds, as now. A machine that refuses at once, as an
older Tend does, still brings the list up at once.

**How to verify**: with nothing leased, wake a linked machine that answers
after 12 seconds: Home stays as it was. One that never answers brings the list
up.
