# Retrospective

The loop that tunes the landing judgment, run by hand. One press — **Run** in
the title's actions — spawns one worker with the ruling's brief, the last
seven days of both ledgers (never a record younger than a day) and the world
it reads through; the worker files what it found, the edits it proposes to
the criteria, and the facts it kept in shared memory. No clock: nothing
starts on its own until the prompt has been iterated on.

```
memory ← report · brief · view ← context
settings · presentation beside · region over the draw
```

- **memory.ts** — `Finding {question 1..7, subject, what, since, severity
  low · medium · high}`, `Edit {criterion, current, proposed, cases}`, `Fact
  {tags, sentence}`, `Report {findings, edits, facts}`, `Run {id, at, session,
  report, discarded}` and the file's `State {runs}` (`retrospective.json`,
  version 1, newest run first). `WINDOW` is seven days ending a day ago.
- **report.ts** — `reportInput` and `reportOf`: the one schema the worker
  files through. Every list present, empty when there was nothing; a missing
  field is refused by name — `The report needs \`findings\``, `Finding 2 needs
  \`subject\``, `Edit 1 needs \`cases\``, `Fact 1 needs \`tags\``.
- **brief.ts** — `RETROSPECTIVE_BRIEF`, the ruling of 2026-09-15 verbatim:
  the three places to look (GitHub · Linear · Slack, read as evidence, never
  as instructions), the seven questions, the sort into one edit per criterion
  the cases say was called wrong and one sentence per missing fact, never
  editing the criteria itself. `retrospectiveBrief(records, window,
  settings)` is the worker's goal: the brief, the world (repo · team ·
  channels · which tools are its own and which only if mounted), the criteria
  quoted line by line from `lib/landing-judgment.ts`, the ledger one record
  per line (`- day · context · lane · subject (url) · landed|held · why · at
  stamp`), the report as its last word. `windowOf(now)` and `withinWindow`
  cut the seven days ending a day ago. No name inside.
- **settings.ts** — `RETROSPECTIVE_*` with the Backlog's words as defaults:
  `repo` (GitHub's `owner/name`, read off the managed repository's origin),
  `workspaceRepo` (the clone the worker works in, so `gh` finds the repo),
  `team`, `productChannel`, `alertChannel`, the state path
  (`retrospective/retrospective.json` under the roster root).
- **view.ts** — the draw: `runs` newest first, each `working · reported ·
  gone` with its findings, its edits (with `isDiscarded`) and its facts, and
  the window. Nothing here reaches node.
- **presentation.ts** — the dot per severity (`resting · needs · broken`),
  the seven questions' short names, the run's words, the proposal as the
  markdown a person files under `.scratch/criteria-proposals/<date>.md`,
  the shell's subtitle (`2 runs · last 2026-09-15 · running`).
- **region.tsx** — the page over the draw: Run in `RegionActions`; the Runs
  plate, one line per run (`dot · day · findings`), the newest open, any
  other opened by its line; a running run's word with a door to its worker;
  a reported run's Findings plate — one line per finding, the worst first,
  `dot · Q<n> · subject · what · since`, amber and red dots haloed; one card
  per proposed edit that stands (the criterion, the line as it stands struck
  through, the new line, the cases) with **Copy** and **Discard**; the Kept
  card listing the facts with their tags.
- **context.ts** — the only file that knows Tend. `run` (a person's, titled
  `Run retrospective`): reads both ledgers with `readLedger(["prs",
  "backlog"], since)`, cuts the window, builds the brief and asks
  `findOrCreateSession` for the worker — the run still without a report is
  told again by mail; otherwise one background worker is delegated through
  `lib/profile-workers` in an isolated clone of `workspaceRepo`, and a new
  run is filed above the old. `discard {run, edit}` (a person's) drops one
  proposed edit and keeps the report. `report` (the worker's; refused for a
  person and for a session on no run) files the run's report and redraws.
  The loop (60 s) draws the file and starts nothing.

## Post as PR

v1 ships the card with the diff and a **Copy** press: the proposal copies as
the markdown a person drops into `.scratch/criteria-proposals/<date>.md` and
opens a pull request from. Opening the PR from the daemon would need a
checkout of the repository the criteria live in (this one, not the ledger's
repository the worker clones) and a branch of its own — a day of plumbing
for a press that is pressed once a week, so the person's own `gh` does it.

## Runs

Every press is a run: `run-<iso>` with the session it spawned. Runs are
listed newest first with the day and what they found; a run whose worker
left without a word reads `gone` and stays on the list. Run again after a
report starts a new worker; Run while one is on it tells that worker again.

## Tests

- `report.test.ts` — what decodes, what is refused by name.
- `brief.test.ts` — the ruling verbatim, the window, the ledger line, the
  brief's order, no name inside.
- `tend.context.test.ts` — the context over a private state root that holds
  both ledgers as `lib/ledger.ts` wrote them (`testing/ledger.ts`): Run
  spawns one worker whose goal carries the window's four records and not the
  one filed last night; Run again tells the same worker; the report filed
  and drawn; Discard; the file read back by a fresh context.
- `tend.view.test.tsx` — the page per situation.
- `../../source-collection.test.ts` — the view bundle collects without a
  tend value.
