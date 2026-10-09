# Upkeep

Uplifters: workers that make Tend better, inside Tend. Upkeep runs on this Mac, never the devbox.

## What comes in

- **Reports** from Tend core (`tend.reports.list`): an agent's `reports.file`, Brian's Report a problem (⌘K or any page), or station code. Tend attaches the facts and folds reports of the same refusal; Upkeep reads both machines' reports every minute.
- **Brian's own words**: Report a problem in Upkeep's header starts an uplifter that waits in its conversation.
- **The log watcher**: every five minutes while it is on, Upkeep reads both daemons' log groups (`tend.logs.groups`) and hands only groups it has not seen to Luna (Pi · `openai-codex/gpt-6-luna`), which files Tend bugs through `reports.file`. Off reads no logs and rests Luna.

## A report's way

1. **Writing the spec** — an uplifter starts on its own in an isolated clone of tend (Claude Code, Brian's own account, Opus 5.5; or Pi · `openai-codex/gpt-6.1-sol` with `UPKEEP_PROGRAM=pi`). It reads, draws the spec on its board, and calls `writeSpec` — or `notTend` with the reason.
2. **Needs your go-ahead** — Brian presses **Go ahead**, tells the uplifter what to change in its conversation, or presses **Not a Tend problem** with a reason.
3. **Building** — the same uplifter builds test-first, pushes to tend main, mirrors station code into the setup's station folders, commits the done ticket under `backlog/upkeep/`, and calls `landed`.
4. **Done**, or **Needs your install** until Brian presses **Installed**. Every reporting session hears once.

## Files

- `memory.ts` — the state (`upkeep.json` under the roster root): reports as cases, their phase and uplifter, the watcher switch and the groups it has seen; every transition is a pure function.
- `station.ts` — the minute loop, the uplifters, the actions, the watcher.
- `brief.ts`, `skill.ts` — what an uplifter and Luna are told; the `uplifter` skill every Upkeep agent carries.
- `settings.ts` — the agents and the paths.
- `view.ts`, `region.tsx`, `desk.tsx`, `presentation.ts`, `tend.view.tsx` — the page (tiers, the watcher strip) and an uplifter's desk: its board and conversation with the report on top.

## Agent policy

Upkeep's agents never run on LiteLLM. Each spawn names its program and model; a Claude Code uplifter that meets a limit walks Settings › Agents' ladder, whose first fallback rung is Pi on the ChatGPT plan.
