ID: SC-03
Status: wontfix
Status was: built, on branch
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

## Amendment (Brian, 26 Oct): Tend runs it

Brian: "This should not need the cc mod to work. This was supposed to be 100% on Tend side and managed by Tend, so you could save a code snippet on one program and get it on the other."

So SC-03 becomes: **Tend runs a saved program itself.** A new verb `code.run {name, args}` executes the record's source in a Tend-owned isolate with one binding, `tools`, where every call goes through the Tend door as the session and is judged by that session's gate exactly as its own calls are; the answer shape is Tend's own, so one source runs the same whatever program the session is on. A saved program reaches Tend tools only, never the program's Read or Bash. `code.run` answers `{result, log}` bounded like a tool result. The Pi `eval` recipe and the mod's `saved()` are no longer required; the guidance says the same thing to every program (Pi, Claude Code, Codex, OpenCode, bare): save with `code.save`, run with `code.run`. The mod's `saved()` may stay as a thin call to `code.run` or be removed. SC-10 (the isolate) is the first build step, since Tend would otherwise execute agent code with the daemon's reach.

## Comments

- 2026-10-26: Release order. The Claude Code guidance tells every session to call `saved(name, args)`, which only exists in the claude-codemode commits on branch `saved-code` (352a87d and the fix on top). Land and roll out that mod before any Tend release carrying 9f11f045d, or Claude Code sessions following the guidance hit a ReferenceError.
- 2026-10-26: One answer shape. Saved code sees Pi codemode's shape in both programs: the mod's `saved()` hands the source tools whose calls resolve `{ content, structuredContent, isError }` (a Tend answer's JSON in `structuredContent`, a refusal's words in `structuredContent.refused`). Code that calls only `mcp__tend__…` tools survives a switch; built-in tool names differ between programs, so code that calls them does not. Both suites run the same source (`board_read` revision) to pin it. Only records of kind `program` run, in both modes.
- 2026-10-26, amended SC-03 built: `code.run {name, args}` (`apps/daemon/src/sessions/code-run.ts`) runs a `program` record in the SC-10 isolate. `tools.board_read(input)` or `tool("board.read", input)` calls the session's agent-projected Tend tools, each judged at the session's program door as `mcp__tend__<name>` and then dispatched through the same procedures, grants and Tend door, resolving `{result, isError, text}`. Program tools, station actions and a nested `code.run` answer as refusals. `code.run` answers `{result, log: [{tool, isError}], ms}`; a throw, the 60 s timeout, the 64 KiB cut or a hung-up caller refuse with the reason. Every program's skill now carries the same two sentences (save with `code.save`, run with `code.run`); the Pi `eval` recipe and the mod's `saved()` are gone from the guidance, so the release-order comment above no longer applies.
- 2026-10-26, review fixes: `code.run`'s whole answer is cut at 64 KiB and its log names only Tend tools (anything else is "(not a Tend tool)"); a refusal that stops the turn (PERMISSION_BLOCK) stops the run, and `code.run` answers the block; a session holds one run at a time. Open for Brian: on a session no Tend gate covers, `judgeTendTool` answers allowed, so the inner calls skip the program's own permission rules (a Claude Code deny on `mcp__tend__sessions_send` does not reach a call made from inside `code.run`). Either refuse `code.run` where no Tend gate covers the program, or keep running and say in the description and guidance that only Tend's gate and grants judge the inner calls.
- 2026-10-26, ruling on gate coverage (the fail-open finding above): a saved program's inner calls are judged exactly as the session's own calls are: by the checker where one gates the session's program, and always by Tend's grants; a program adds no reach. `code.run` is not refused on an ungated session. Built: `judgeTendTool` journals each ungated call (`by: "ungated"`, reason "No checker gates this session's program; Tend's grants still apply."), so Safety's list of every check shows it; the code.run description and the `SAVE_CODE` guidance say who judges the calls; a test in `procedures.test.ts` pins that a program on an ungated session is still refused a tool its grants do not reach (`requests.list`, "no current grant") and that the checker is never asked. A program reaches a Tend tool by its `mcp__tend__` name as well as its plain name. A Claude Code permission rule written for `mcp__tend__…` still does not reach a call made from inside `code.run`; only the checker and the grants do, which the description now says.
- 4 Dec: station app retired; what is still wanted, a run by name through the gate, is SC-11.
