ID: CONTRIB-2
Status: done
Landed: f3dce9763
Type: bug
Created: 2026-12-23
Project: contributing

# A development Tend ends whole

**Why**: If `bun run dev` is killed hard, its daemon and its page server keep
running. If its daemon is stuck, Ctrl+C waits forever, and a second one does
nothing.

**What**: Both end when dev is gone, however it ended. A daemon that does not stop
in time is ended.

**How to verify**: kill dev hard: nothing it started runs two seconds later. With a daemon
that ignores the signal, one Ctrl+C gives the terminal back.
