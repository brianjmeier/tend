ID: SC-09
Status: wontfix
Type: task
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# tool_code's saved snippets are not a second mechanism for the same job

**Why**: Pi's `tool_code` has `saveAs`/`saved`/`args`, the shape the status board wanted. It cannot reach Tend's tools: they are `codemode`-exposed (deferred) MCP tools, and `tool_code` scopes a run to `pi.getActiveTools()`, so `mcp__tend__board_patch` answers "Available: (none)". Its snippets are also machine-wide files under `~/.pi/tool-code/saved` that outlive every session, so they are not disposable.

**What**: For Tend sessions, Tend's saved code (SC-02, SC-03) is the one route. Either `tool_code`'s guidance says so, or `saved` resolves a Tend record through `code.get`. Decide which in the setup repo. Do not widen `tool_code` to deferred tools without also moving its store under the session.

**How**: Brian's pi extension, not this repo.

**Ref**: `~/.pi/agent/extensions/mcp-code-mode.ts:39` (`SAVED_DIR`), `:803-814` (`allowedToolSet`), `:503` (`eval`/`Function` blocked); `apps/daemon/src/agents/pi-extension.ts:107-113` (`exposure: "codemode"`); dev-brian `status-board-log.md` 18:56

**Now**: One guidance line, or a resolver.

**Toward Tendy**: One way to keep code, whichever program a sprout runs.

## Comments

- 4 Dec: station app retired; its rule, one route for saved code, is carried into SC-11.
