# UPK-232 — Every Pi session is told Tend's actions are in `codemode`, and `tool_code` does not reach them

ID: UPK-232
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-340 (reports #137 and #133). Pi Workers on DeepSeek via venice on dev-brian reported "No Tend action is served" and "no Honeycomb tool". Siblings on Opus and gpt-6.1-sol, delegated the same way, used Tend normally. The catalogue was there. `createTendPiExtension` (`apps/daemon/src/agents/pi-extension.ts`) registers Tend on every `session_start` through Pi's MCP client with `exposure: "codemode"`, and it never checks the model or provider. The weak model called only Brian's `tool_code` extension: it ran `listTools()`, then `searchTools` (ReferenceError), then `ALL_TOOLS` (not defined). Its sandbox has no MCP namespaces. The model never called `codemode`. Nothing on Tend's own surface told it which of the two tools holds the catalogue.

## What

- `PI_PRESENCE` (`packages/tend/src/agent-guidance.ts`) is Tend's Pi presence plus one line. Every Pi launch appends it to the system prompt, whatever the model: "Tend's actions (and other MCP servers) are in the `codemode` tool: start with describeNamespace("tend"). `tool_code` does not reach them." `pi()` (`packages/tend/src/programs/pi.ts`) uses it.
- The Workers station gives a Pi Worker `piMonitorGuidance`, which is the `worker-monitors` skill plus the same line. `workerSkillsOf` now takes the program id. Other programs keep the plain skill. The station calls no new daemon procedure, so it runs unchanged on the installed daemon.
- Not done: a native Pi tool named `tend`. The MCP server already uses that name, and its description says "not tools.tend". A second thing named `tend` would muddle that.
- Setup note for the keeper: Brian's `tool_code` sandbox (ai-sharing `pi/agent/extensions/mcp-code-mode.ts`) does not forward MCP namespaces. Forwarding them, or having its `searchTools` point to `codemode`, is a setup change outside Tend.

Tests: `packages/tend/src/agents.test.ts` ("every Pi launch, whatever its model or extra args, names codemode…") and `examples/stations/brian/stations/workers/worker-program.test.ts` ("a Pi Worker's monitor skill names codemode…").

## Comments

- Verification: the code shows registration does not depend on the model. dev-brian could not be reached from the builder (SSH banner timeout), so the live check is still open: start a DeepSeek Pi Worker after the install and have it arm a monitor through `codemode`. Brian or the keeper should run it after installing.
- Landed in the commit that carries this ticket (trailer `R-340 · UPK-232`).
