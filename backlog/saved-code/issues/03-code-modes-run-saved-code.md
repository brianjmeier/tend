ID: SC-03
Status: built, on branch
Type: task
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# Both code modes run saved code by name, through the session's own permission gate

**Why**: Saved code must not be a way around a denial. Pi codemode runs nested calls through its tool pipeline, so `tool_call` hooks and Tend's gate apply to each one. The Claude Code mod sends every call through `$.tool.call`, but it refuses `eval`, so the 22 Oct trick does not exist there.

**What**: Pi: the guidance shows `const s = await tools.mcp__tend__code_get({name}); (0, eval)("(" + s + ")")(tools, args)`. Claude Code: the mod gets a `saved(name, args)` built-in that reads the source with the same tool call and interprets it in its sval sandbox, as it interprets any program text already. Either way every call the saved code makes is a real tool call, gated per call.

**How**: Guidance in `PI_CODE_MODE` and `CLAUDE_CODE_MODE`; one built-in in brianjmeier/claude-codemode (setup repo, a separate change). No daemon runner.

**Ref**: Pi `dist/extensions/codemode/tool.js:8-10` ("permission checks apply exactly as for direct calls"); `apps/daemon/src/agents/pi-extension.ts:151-152` (gate on `tool_call`); claude-codemode `README.md` "Permissions and containment"

**Now**: Guidance plus one mod built-in.

**Toward Tendy**: Sprouts reuse a scarf's locked programs the same way, whichever program they run on.

## Comments

- 2026-10-26: Release order. The Claude Code guidance tells every session to call `saved(name, args)`, which only exists in the claude-codemode commits on branch `saved-code` (352a87d and the fix on top). Land and roll out that mod before any Tend release carrying de97c5faa, or Claude Code sessions following the guidance hit a ReferenceError.
- 2026-10-26: One answer shape. Saved code sees Pi codemode's shape in both programs: the mod's `saved()` hands the source tools whose calls resolve `{ content, structuredContent, isError }` (a Tend answer's JSON in `structuredContent`, a refusal's words in `structuredContent.refused`). Code that calls only `mcp__tend__…` tools survives a switch; built-in tool names differ between programs, so code that calls them does not. Both suites run the same source (`board_read` revision) to pin it. Only records of kind `program` run, in both modes.
