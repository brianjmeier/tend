# Upkeep

Uplifters: workers that make Tend better, inside Tend. Upkeep runs on this Mac, never the devbox.

## What comes in

- **Reports** from Tend core (`tend.reports.list`): an agent's `reports.file`, Brian's Report a problem (⌘K or any page), or station code. Tend attaches the facts and folds reports of the same refusal; Upkeep reads both machines' reports every minute.
- **Brian's own words**: Report a problem opens the keeper, where he tells it what went wrong.
- **The log watcher**: every five minutes while it is on, Upkeep reads both daemons' log groups (`tend.logs.groups`) and hands only groups it has not seen to the watcher, which files Tend bugs through `reports.file`. A group is one message with one reason; it names each session (or report, pull request, machine) its lines name with that subject's own count, so a filing says "N times across M sessions" and never gives the group's count as one session's. Off reads no logs and rests it.

## A report's way

One standing **keeper** owns the backlog; Brian talks to one conversation, never one agent per report.

1. **Keeper reading** — Upkeep mails new reports to the keeper, at most eight at a time and the next ones once its turn is done. The keeper joins duplicates (`merge`), closes what is not Tend (`notTend`), and reads the code in its clone of tend.
2. **Asking the reporter** — `askReporter` mails the agents that filed it; Upkeep reads each one's reply once it rests and mails it to the keeper, or says none came in two hours.
3. **Needs your answer** — only a product decision goes to Brian: `ask` marks it and puts the question on the keeper's board, where Brian answers; Upkeep sees the answer, the keeper gets it as mail, and the report goes back to Keeper reading.
4. **Queued, then Building** — `writeSpec` settles the spec and Upkeep starts a builder on it at once, as many at a time as the `buildersAtOnce` setting allows (six unless set in Settings › Stations or `upkeep/settings.json`), on the uplifters' models (a model this Mac does not offer is skipped; a builder that cannot start is tried again after half an hour). No one presses Go ahead. The builder builds test-first, pushes to tend main, mirrors station code into the setup's station folders, commits the done ticket under `backlog/upkeep/`, and calls `landed` — or `hold` with the reason, which goes back to the keeper; the spec written again goes to the same builder. A builder whose conversation stops mid-build is woken once and reads **builder stopped** until it is back; one resting two hours without landing or holding goes back to the keeper.
5. **Done**, or **In the next install** until the Tend build running here carries its commit; Upkeep sees that on its own. Every reporting session, of the report and of the ones joined to it, hears once. Done and closed reports leave the page after the last five.

State from the per-report Upkeep (version 1) migrates on read: its uplifters rest and their reports go to the keeper.

## A failing station's way

1. **Failing** — Upkeep hears both machines' station health (its `stationHealth` section) when it starts and whenever a station's frame changes; it never reads it on a timer. A station wearing a failure of its own code (a frame whose `frameTraitOf(kind).failure` is `"code"`) stands under Stations with **Fix in Upkeep**; one its settings refused (`settings-refused`) is left to Configure. Upkeep mails the keeper about such a failure, the way the log watcher hands on new groups: the machine, the station, the failure and the top frames in the station's own files. It mails once per failure (machine, station and failure text with its numbers set aside, kept in `upkeep.json` across reloads), never again while that failure stands, and again only after the station was healthy. No fixer starts on its own, and Upkeep never mails about or offers to fix itself.
2. **Fixing** — the press starts a fixer on this Mac, whichever machine runs the station, in an isolated clone of the setup (`UPKEEP_SETUP_REPO`, ai-sharing), on the uplifters' models. Its brief carries the failure and, when its code threw, the stack naming the station's own files and lines, where the source is, the station's last three changes, its log groups and the test command. Pressing again opens the same fixer.
3. **Landed** — the fixer calls `landFix` with a summary. Upkeep's code refuses, landing nothing, while the live checkout (`UPKEEP_SETUP_CHECKOUT`) is off main, holds uncommitted changes in that station, or holds commits origin does not, and while origin changed the station since the clone's base; those checks come first. Then it runs `bun test contexts/<station>` in the clone (red refuses) and takes origin's main into the live checkout fast-forward only. Then it loads the clone's station through a guarded replace (a moved source refuses), commits only that station's files and pushes main; when origin moved during the landing it takes origin's main once more and pushes again. One landing runs at a time.
4. **Watching**, then **Healthy** after ten minutes of the landed version running with no failure (the minute pass counts the window on the health last heard): the fixer hears it and stops. A failure goes back to the fixer once (**Failed again**); a failure after the second landing, or the fixer's `cannotFix`, reads **Needs you**. **Let it go** closes a fix and stops its fixer.

## Files

- `fixes.ts` — the fixes (`fixes.json` beside `upkeep.json`): each failing station's fix, its landings and its phase; the phase moves by one table over the health read.
- `landing.ts` — what `landFix` does: the tests in the clone, the guarded replace, the commit and the push.
- `memory.ts` — the state (`upkeep.json` under the roster root): reports as cases, their phase, the keeper and each case's builder, the watcher switch and the groups it has seen; every transition is a pure function.
- `station.ts` — the minute loop, the keeper and builders, the actions, the watcher.
- `brief.ts`, `skill.ts` — what the keeper, a builder and the watcher are told; the `uplifter` skill every Upkeep agent carries.
- `settings.ts` — the agents and the paths.
- `view.ts`, `region.tsx`, `desk.tsx`, `presentation.ts`, `tend.view.tsx` — the page (tiers, the watcher strip) and a builder's desk: its board and conversation with the report and spec on top.

## Agent policy

Upkeep is fenced to Claude Code and Pi, never on LiteLLM (`agents: { programs: ["claude-code", "pi"], providers: { deny: ["litellm"] } }`). Its keeper, builders and fixers start on the one model the uplifters' pick names; Upkeep walks no ladder of its own. A spent limit moves them along the Mac's `upkeep` ladder (Claude Code, then Pi on the ChatGPT plan), and they come back when the limit resets. A pick that cannot start is tried again on the next pass, or, for a builder, after half an hour.
