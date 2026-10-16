# Upkeep

Uplifters: workers that make Tend better, inside Tend. Upkeep runs on this Mac, never the devbox.

## What comes in

- **Reports** from Tend core (`tend.reports.list`): an agent's `reports.file`, Brian's Report a problem (⌘K or any page), or station code. Tend attaches the facts and folds reports of the same refusal; Upkeep reads both machines' reports every minute.
- **Brian's own words**: Report a problem in Upkeep's header starts an uplifter that waits in its conversation.
- **The log watcher**: every five minutes while it is on, Upkeep reads both daemons' log groups (`tend.logs.groups`) and hands only groups it has not seen to Luna (Pi · `openai-codex/gpt-6-luna`), which files Tend bugs through `reports.file`. Off reads no logs and rests Luna.

## A report's way

1. **Writing the spec** — an uplifter starts on its own in an isolated clone of tend (Claude Code, Brian's own account, Opus 5.5; or Pi · `openai-codex/gpt-6-luna` with `UPKEEP_PROGRAM=pi`). It reads, draws the spec on its board, and calls `writeSpec` — or `notTend` with the reason.
2. **Needs your go-ahead** — Brian presses **Go ahead**, tells the uplifter what to change in its conversation, or presses **Not a Tend problem** with a reason.
3. **Building** — the same uplifter builds test-first, pushes to tend main, mirrors station code into the setup's station folders, commits the done ticket under `backlog/upkeep/`, and calls `landed`.
4. **Done**, or **Needs your install** until Brian presses **Installed**. Every reporting session hears once.

## A failing station's way

1. **Failing** — Upkeep hears both machines' station health (its `stationHealth` section) when it starts and whenever a station's frame changes; it never reads it on a timer. A station wearing a failure of its own code (a frame whose `frameTraitOf(kind).failure` is `"code"`) stands under Stations with **Fix in Upkeep**; one its settings refused (`settings-refused`) is left to Configure. Nothing starts on its own, and Upkeep never offers to fix itself.
2. **Fixing** — the press starts a fixer on this Mac, whichever machine runs the station, in an isolated clone of the setup (`UPKEEP_SETUP_REPO`, ai-sharing), on the uplifters' models. Its brief carries the failure and, when its code threw, the stack naming the station's own files and lines, where the source is, the station's last three changes, its log groups and the test command. Pressing again opens the same fixer.
3. **Landed** — the fixer calls `landFix` with a summary. Upkeep's code refuses, landing nothing, while the live checkout (`UPKEEP_SETUP_CHECKOUT`) is off main, holds uncommitted changes in that station, or holds commits origin does not, and while origin changed the station since the clone's base; those checks come first. Then it runs `bun test contexts/<station>` in the clone (red refuses) and takes origin's main into the live checkout fast-forward only. Then it loads the clone's station through a guarded replace (a moved source refuses), commits only that station's files and pushes main; when origin moved during the landing it takes origin's main once more and pushes again. One landing runs at a time.
4. **Watching**, then **Healthy** after ten minutes of the landed version running with no failure (the minute pass counts the window on the health last heard): the fixer hears it and stops. A failure goes back to the fixer once (**Failed again**); a failure after the second landing, or the fixer's `cannotFix`, reads **Needs you**. **Let it go** closes a fix and stops its fixer.

## Files

- `fixes.ts` — the fixes (`fixes.json` beside `upkeep.json`): each failing station's fix, its landings and its phase; the phase moves by one table over the health read.
- `landing.ts` — what `landFix` does: the tests in the clone, the guarded replace, the commit and the push.
- `memory.ts` — the state (`upkeep.json` under the roster root): reports as cases, their phase and uplifter, the watcher switch and the groups it has seen; every transition is a pure function.
- `station.ts` — the minute loop, the uplifters, the actions, the watcher.
- `brief.ts`, `skill.ts` — what an uplifter and Luna are told; the `uplifter` skill every Upkeep agent carries.
- `settings.ts` — the agents and the paths.
- `view.ts`, `region.tsx`, `desk.tsx`, `presentation.ts`, `tend.view.tsx` — the page (tiers, the watcher strip) and an uplifter's desk: its board and conversation with the report on top.

## Agent policy

Upkeep's agents never run on LiteLLM. Each spawn names its program and model; a Claude Code uplifter that meets a limit walks Settings › Agents' ladder, whose first fallback rung is Pi on the ChatGPT plan.
