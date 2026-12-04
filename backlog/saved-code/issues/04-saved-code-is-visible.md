ID: SC-04
Status: wontfix
Status was: built, on branch
Type: task
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# Brian sees what a session saved and what its monitors are doing

**Why**: The status board's renderer was invisible: it lived in a transcript entry. The only way to see the herald's monitors from outside was reading `monitors.json` on disk, which holds `enabled`, `runs`, `consecutiveFailures` and the last alert summary for every monitor on the station while the card shows one chip ("ran 2m", "1 of 3 alert") with a hover title. Brian (25 Oct): "we should use this to also make visualizing the monitors status and activity better".

**What**: One chip on the session card folds both: `2 saved · 1 of 3 alert`. Opening it shows one page with two lists. Saved code: name, kind, revision, saved at, sha, source. Monitors: name, what it watches (description), enabled, status, last summary, last alert at, runs, consecutive failures, next run, `when` and `then`, and the last few results as a strip so a flapping check reads as flapping. It is a read of SC-02's store and of the monitor record; nothing is drawn on the session's board unless the session asks. A scarf's page lists every sprout's monitors the same way once TP-05's read grant exists.

**How**: Extend `MonitorFact` (status, summary, at, runs, ran today) with consecutive failures, last alert at, next run, when, then and a short result history, all from the monitor record the runner already keeps; fold the saved-code facts into the same chip. The page reuses the file viewer for source and a plain list for monitors; no new board shape.

**Ref**: `examples/stations/brian/stations/workers/monitors/monitor-facts.ts`, `docs/worker-monitors.md` "UI" (`monitorsChip`)

**Now**: One chip and a read-only page that finally shows monitors as more than a word.

**Toward Tendy**: The tile Tendy shows when it offers to lock something, and the "watching" line on a sprout's card and Signals region on the desk.

## Comments

- 2026-10-26 (SC-04 build): the station that holds a session reads its saved code through a trusted-station-only `tend.code.held({session})` (no wire verb, no agent tool); it keeps none and runs none, and another station is refused. SC-02's "station code neither keeps nor reads it" now reads "only reads, with code.held, the saved code of a session it holds". The page's sources come through the Workers action `readSavedCode` (the person, or a delegate such as the Workers lead). A check keeps its last eight results and when it last alerted; the next run of a check is its last run plus the 30 s loop. The source shows in the kit `CodePreview`, not the editable `FileEditor`.
- 2026-10-26 (SC-04 review): the session card's chip is read-only. A card chip is a plain string in core (`Card.chips: string[]`, drawn as text by `DefaultStationView`), so it carries the folded words and nothing to press; the Workers row's chip is the one that opens the page. A pressable card chip would be a generic core change and is not part of SC-04.
- 2026-10-26 (SC-04 review), awaiting Brian: `readSavedCode` is delegable and in the Lead's reads, so the Workers lead can read a Worker's unlocked sources. The spec says unlocked code is never on another session's path ("no other session can read it"; SC-Q7 "no sharing before lock"). Options: (a) keep `readSavedCode` person-only and name it as a page-action policy exception; (b) delegate a listing only (names, kinds, revisions, no sources) and keep sources person-only; (c) accept Lead reads and record that as a ruling in the spec. It stays as built until Brian rules.
- 2026-10-26 (SC-04b built): the page shows runs. `code.run` notes each run of a program on its record (`runs: {count, recent}`, the last 20, each `{at, ms, ok}` or `{at, ms, ok: false, error}` with the error's first line cut at 200 characters); a save starts a fresh ledger, and a run whose revision was replaced or removed, or whose session left, is not noted. `code.list`, `code.get` and `code.heldList` carry it; `SavedCodeFact` keeps the last run and the count, and the page shows them under each program (`never run` before the first). The chip is unchanged. Open for Brian: whether a new revision should keep the old revision's runs.
- 2026-10-26 (SC-04b review fixes): a note names the saved instance by revision, `savedAt` and `sha256`, so a run of a removed record is not noted on a re-save that restarts at revision 1; a run's `ms` is kept as a whole number of at least 0, so a clock that steps back cannot leave a ledger the next start refuses; the run is noted once after its outcome is settled, and a note that cannot be written goes to the daemon log, never into the answer or over the program's own error.
- 4 Dec: station app retired; what is still wanted is SC-12.
