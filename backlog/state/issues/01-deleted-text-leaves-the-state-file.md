ID: STATE-1
Status: backlog
Landed:
Type: bug
Created: 2026-12-23
Project: state

# Deleted text leaves the state file

**Why**: SQLite marks deleted rows as free space and keeps their bytes until it
needs the room. Text from a forgotten machine, a deleted garden or a cleared
question can be read in `state.db` for a long time.

**What**: What Tend deletes is overwritten when it is deleted. Text left by earlier
versions is cleared once.

**How to verify**: write marked text, delete it, close Tend, and search the bytes of the
file and of its write-ahead log: none is left. Saves take no longer.
