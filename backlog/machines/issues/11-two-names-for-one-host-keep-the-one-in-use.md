ID: LINK-11
Status: backlog
Landed:
Type: bug
Created: 2026-12-23
Project: machines

# With two names kept for one host, the one in use is linked

**Why**: A setting from before LINK-9 can name one host twice. The far daemon keeps
the name it was started with, and Home drops Tendies listed under another. If
it runs under the second name and has no live Tendies, or if the person
removes the name in use, its Tendies do not show at Home. One host spelled in
two ways is still linked twice.

**What**: Link the name the far daemon says it runs under, and tell two spellings
apart by the daemon that answers.

**How to verify**: keep two names for one host, start its daemon under the second and start
a Tendy there: it shows at Home. Remove either name: it still does.
