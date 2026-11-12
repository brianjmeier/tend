# UPK-440 — Claude Code's own subagents are refused in Tend and sent to Workers' delegate

ID: UPK-440
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-615 (report 320). Claude Code sessions in Tend started subagents with their built-in Agent tool (Explore, general-purpose, builder and others). Those run inside the parent process: they are not on the board, Brian cannot take them over, Safety does not judge them as their own sessions, and their model and billing skip Workers' routing. A proxy to `actions.workers.delegate` is not possible because Claude Code hooks cannot return a tool result. Safety's `NATIVE_ASKS` refused only `AskUserQuestion` and `ask_user`; nothing named `Agent` or `Task` (its older name), so they passed like any other native tool.

## What

- `examples/stations/brian/stations/safety/station.ts`: `NATIVE_SUBAGENTS` refuses `Agent` and `Task` on the `claude-code` door for every gated session, ahead of the rules and the reviewer, with a reason that steers to `actions.workers.delegate`, then `actions.workers.wait` or the completion mail.
- `examples/stations/brian/stations/workers/collaboration-guidance.ts`: one line, "Claude Code's Agent tool is refused in Tend; use actions.workers.delegate."
- Tests in `safety/tend.station.test.ts`: Agent and Task are refused without a review; AskUserQuestion keeps its refusal; ToolSearch is allowed; a pi call to a tool named Agent is untouched.
- Out of scope: pi's `subagent` tool, the possible next case.
- The reason ends "it starts knowing nothing of your work" instead of the spec's "no context of yours": station source may not use the word context (tooling/station-vocabulary.test.ts).

## Comments

- Landed in the commit that carries `Upkeep: R-615 · UPK-440`.
