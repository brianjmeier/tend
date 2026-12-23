ID: LINK-9
Status: done
Landed: d4d32f94b
Type: bug
Created: 2026-12-23
Project: machines

# One host is linked under one name

**Why**: The setting for linked machines takes the same host under two names. Both
links then read the same daemon as the same reader, and each read throws away
the other's history, so every listing is sent whole.

**What**: A second name for a host that is linked already is refused, and the
refusal says under which name it is linked.

**How to verify**: link one host under two names: the second is refused. One that was kept
this way before still loads, and Tend says which name to remove.
