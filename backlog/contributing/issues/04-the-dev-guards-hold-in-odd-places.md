ID: CONTRIB-4
Status: backlog
Landed:
Type: bug
Created: 2026-12-23
Project: contributing

# The guards of a development Tend hold after a time zone change and off a link

**Why**: The guard that ends what a killed dev started knows a process by the start
time `ps` prints in local time, so after a time zone change it ends nothing.
The guard of the installed Tend's socket accepts a link to a socket that is not
there yet. And dev may not start for an account the system has no entry for.

**What**: Read `ps` in UTC with a second or two to spare, follow the link itself
when its target is missing, and look the account up only when a socket is
named.

**How to verify**: change the time zone while dev runs and kill it: nothing is left. Name a
link to a missing installed socket: it is refused.
