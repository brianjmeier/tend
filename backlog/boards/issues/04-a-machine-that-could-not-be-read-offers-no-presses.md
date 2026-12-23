ID: BOARD-4
Status: done
Landed: e407e9a11
Type: bug
Created: 2026-12-23
Project: boards

# A machine that could not be read offers no presses

**Why**: When a connected machine refuses or fails a read, Resources says that it
could not be read, and still offers Release and Keep and shows its old load,
memory and disk as if they were current.

**What**: After a failed read the presses go and the numbers are shown as old, as
for a machine out of reach. A machine that is only slow keeps its presses.

**How to verify**: let one read of a linked machine fail: no press is offered. The next good
read brings them back.
