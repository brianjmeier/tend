ID: LINK-1
Status: backlog
Landed:
Type: bug
Created: 2026-12-22
Project: machines

# A daemon displaced by one linked from another machine stays down

**Why**: When another machine links this one, its daemon asks the daemon
holding this data folder to stop and takes the folder over
(`apps/daemon/src/machines/take-over.ts`). The supervisor on this machine
then starts the displaced daemon again. It finds the folder held, says
"another daemon runs on this folder" and ends, over and over: every 2 seconds
under systemd, and as often as launchd allows on a Mac. The log grows, and
nothing tells the person why their own Tend does not answer.

**What**:

- A daemon that finds its folder held by a linked one asks its supervisor to
  let it go, as a daemon older than its data already does
  (`apps/daemon/src/supervisor/index.ts`).
- Opening Tend on this machine says which machine holds the folder and what
  to do.
- Once the link ends, opening Tend or logging in again starts this machine's
  own daemon.

**How to verify**:

- On Linux with systemd, link a machine whose own daemon runs as a service.
  Its restart count stays the same for a minute, and its log gains one line.
- The same with a daemon a window started, and with the Mac's launch agent.
- End the link, open Tend there, and its own daemon answers.
