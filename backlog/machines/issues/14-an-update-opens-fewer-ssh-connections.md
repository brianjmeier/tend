ID: LINK-14
Status: backlog
Landed:
Type: task
Created: 2026-12-23
Project: machines

# Putting Tend on a linked machine opens fewer ssh connections

**Why**: Now that a machine downloads its own build, much of the time left is
opening ssh connections. An update opened six in a row. With 7 s for each, as measured
through a cloud tunnel, that is about 40 of 91 s.

**Trigger**: people still find an update of a linked machine slow, or a step is added
that needs one more connection.

**What**: Steps that follow each other share a connection: asking what the machine is,
looking at what it holds and downloading the build, then taking off your
folder and starting Tend.

**How to verify**: time an update with 7 s added to each ssh connection. It opens at most
three before the link, and every fallback still works.
