ID: LINK-10
Status: backlog
Landed:
Type: bug
Created: 2026-12-23
Project: machines

# A Stop holds while a restarted linked machine waits for Home

**Why**: After a restart a linked machine waits up to a minute for Home's choice of
Automations before it brings back a turn the restart cut. A Stop sent in that
minute is answered "stopped" and then forgotten, because the Tendy has no run
(`tendies.stop` in `apps/daemon/src/tendies/index.ts`). The window offers no
Stop there, so it takes a call. Listeners on that machine can also start by
the old choice until Home is read.

**What**: A Stop in that minute keeps the turn stopped. Listeners wait for the same
choice.

**How to verify**: cut a turn, restart the linked machine with the link down, stop the Tendy
and bring the link back: the turn stays stopped.
