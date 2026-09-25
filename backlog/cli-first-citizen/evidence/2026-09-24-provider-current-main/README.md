# Provider replay on current main: local gate record

Code/test head `69dd06f4bf3c158910f9b2ad1fa84c3d3fefab88`, based on `main@016a51adf65d5a80a9a70a81601cb4f83e7fcc38`. Three provider integration commits replay patch-identically; four test-only follow-ups cover the Mac Bun scratch-home cache, the REL-02 tip standing, a fresh board in the CLI privacy fixture, and an acceptance fake-agent fixture that loads only its authored program source.

SDK-08's main schema v4 request records migrate through provider schema v8 without losing pending/settled request bodies. Brian confirmed his installed Tend has only run main or released builds; prerelease provider schemas v4–v7 are not an installed-state input. The actual-main-v4 fixture and request/catalogue/board/provider focused selection passed 490 tests. The provider scratch-home proof passed 5 tests. The real-daemon conversation acceptance gate passed 12/12, including fake agent, Claude Code, OpenCode and Codex transports backed by deterministic child programs.

## Local CI

| Gate | Result |
| --- | --- |
| Full `check-types`, `check-deps`/runtime ownership | Pass |
| Desktop and mobile web builds, sidecar build | Pass |
| `core` shard alone | 2,843 pass, 24 skip, 42 tracked todo, 0 fail |
| `contexts` shard alone | 729 pass, 1 fail/1 error: unchanged `successful view history is bounded` 5-second timeout, reproduced alone on exact main and this head |
| `machines` shard alone with local socket access | 775 pass, 91 platform skips, 0 fail |
| `ui` shard alone | 2,386 pass, 4 fail: two paired-mobile-artifact failures reproduced on exact main; two Unix-socket `EPERM` cases pass 2/2 with socket access |
| `examples` shard alone | 2,009 pass, 5 platform skips, 0 fail |
| `test:gate` with local socket/sidecar access | 51 pass, 8 platform/soak skips, 0 fail |

An initial parallel `bun run test` was terminated while core/contexts advanced under host load. Its other failures were 5-second slow-fixture timeouts, the paired-mobile-artifact baseline failures, and the then-unfixed CLI fresh-board fixture. The latter was reproduced on exact main and fixed here with `create:true`. The separate shard runs above are the final exact-head gate matrix. Raw local logs are in `/private/tmp/tend-provider-final-*.log`.

## Remaining product proof

The fake child and protocol gate do not prove a person's real signed-in Codex/OpenCode launch or Claude's live multi-select/MCP interaction. Those live demonstrations stay open. Before any installed release, bump the pinned desktop/native build version consistently and rerun its release gate; this work did not install over Brian's daily driver or touch `~/.config/tend/`.
