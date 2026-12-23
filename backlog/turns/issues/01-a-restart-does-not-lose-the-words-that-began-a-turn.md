ID: TURN-1
Status: done
Landed: 795e9af91
Type: bug
Created: 2026-12-23
Project: turns

# A restart does not lose the words that began a turn

**Why**: When Tend restarts right after a message began a turn, the program is
told only to continue the interrupted work. If it had not saved the message
yet, it goes on without knowing what it said. The message is in the chat, and
its sender was told it arrived. Whether the program saw it (`live.seen` in
`apps/daemon/src/turns/index.ts`) is not kept, and for OpenCode and
Antigravity it only says that Tend sent it.

**What**: Keep the words that began a turn until the program shows that it read
them. After a restart before that, say them again together with the words to
continue. A turn the program had shown signs of hears only those, as now.

**How to verify**: cut a turn before and after the program's first sign of it, for each
program: only the first hears the message again, and the chat shows it once.
