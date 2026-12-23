ID: QA-12
Status: done
Landed: 0dd72ecd2
Type: bug
Created: 2026-12-23
Project: self-testing

# A journey cut off early leaves nothing

**Why**: A journey makes its temporary home before it can remove it. Ctrl+C or an
error in that moment, closing the terminal, or killing the run leaves the
folder in `/tmp`.

**What**: However a run ends, its home goes, at the latest when the next run
starts. A home that is in use is never removed.

**How to verify**: cut a run off at five moments in each of the four ways and start another:
no home is left, and one that is in use still works.
