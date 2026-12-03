ID: AFTER-279
Status: ready-for-agent
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A daemon's state survives a power cut, and it never starts empty in silence

**Why**: After two resets by hand, all four generations of a daemon's state index were zero bytes and a quarter of its parts too: writes are renamed into place and never flushed, and every generation is seconds old. The daemon set the bad files aside, started on an empty document and said nothing; `opened.setAside` is never read. The worktree sweep then ran against an empty roster. A whole copy from the last update sat beside it and booted at once when put back by hand; no supported way to do that exists.

**What**: A write said to be done is on disk. A start that sets state aside says what it set aside and what it booted. When no generation boots and the copy kept at the last update checks out whole, that copy boots. A start that set state aside and booted nothing gives up no worktree. The sweep logs what it removes.

**How**: In `apps/daemon/src/state`, `packages/world` (`Files`), `apps/daemon/src/worktrees`. `restore()` and `generations()` are called by nothing outside tests: one is put to use or both stay.

**How it is proved**: A power-cut test through the injected files; opening tests for each case; a sweep test; the cost of a commit before and after, measured on the real disk.

- 3 Dec, 19:28 (FD-R547): filed from the incident on the devbox; being built on `brian/state-safe`, to be read by an independent reviewer since it changes what a daemon boots.
