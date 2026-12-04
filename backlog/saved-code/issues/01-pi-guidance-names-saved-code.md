ID: SC-01
Status: wontfix
Status was: built, on branch; superseded by SC-03 (03-code-modes-run-saved-code.md)
Type: task
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# Pi sessions are told that codemode keeps code as well as cursors

Superseded by SC-03 as amended: Tend runs saved code with code.run.

**Why**: On 22 Oct the status board found by accident that Pi's codemode `store`/`load` plus a live `eval` keeps a renderer between calls; each refresh fell from about 12 KB to 7 KB. Its log: "Nobody should have to discover this by accident." Today the Pi guidance says only "store/load keeps scratch IDs and cursors".

**What**: The Pi code-mode guidance says a function's source can be stored once and run with `eval` on later calls, that it lives in this session's transcript only (gone on a program switch or a new session), and that SC-02 replaces it once built. Claude Code guidance says nothing: its mod refuses `eval`.

**How**: One paragraph in `PI_CODE_MODE`; the guidance test pins the words. No code path changes.

**Ref**: `packages/tend/src/agent-guidance.ts:93`; Pi `docs/codemode.md` ("Store values": per-session `codemode-store` entries, 256 KiB a value, 1 MiB total); dev-brian `status-board-log.md` 18:56 and 19:16

**Now**: A stopgap that costs one paragraph and is honest about its limits.

**Toward Tendy**: Retired by SC-03, which gives both programs the same route.

## Comments

- 4 Dec: station app retired; superseded by SC-03 already; in Gardens SC-11 says one thing to every program.
