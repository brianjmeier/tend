# Retrospective

The loop that tunes the landing judgment, run by hand. One press — **Run** in
the title's actions — spawns one worker with the ruling's brief, the last
seven days of both ledgers (never a record younger than a day) and the world
it reads through; the worker files what it found, the edits it proposes to
the criteria, and the facts it kept in shared memory. No clock: nothing
starts on its own until the prompt has been iterated on.

DAY-06: it also runs on a station's **friction**. Day asks — only on
Brian's Take of a retrospective its assistant proposed — through a
`retrospect {station, title, records, why}` request (`lib/friction.ts`); only Day
may ask, any other asker or kind is refused saying why. Each request starts
one background worker (`friction-<request id>`, `Retrospective · <title>
friction`, the station's title as Day sent it) briefed by `frictionBrief`: the records, read as evidence; the
station's own code read through a draft (`actions.workers.contextSource`);
changes that would remove the friction staged with
`actions.workers.replaceContext`, landing only on Brian's Allow. The worker
is minted an unreviewed grant on Workers' three replacement verbs (epoch
`retrospect-<request id>`) and files `reportFriction {findings,
improvements, facts}`: each finding the eighth question (`A flow was
awkward or went wrong`, its flow the subject), each improvement the askId
it staged. The run carries `scope` and `improvements` in the file (absent
in an older one: a landing run, none); Run never speaks to a friction run.
Every draw publishes the friction runs to `retrospects.json` beside the
state (`lib/retrospects-file.ts`); Day places each finding, and each staged
change, under the group of the station it is about in Needs you. On the
page a friction run's line wears `Friction · <title>`, its detail shows
why it was asked, its findings and one card per proposed improvement — no
criteria edit. Brian's confirmed undo of the Take reaches here as
`stop-retrospect {request}` — from Day only, like the ask —: every change
the run's worker staged that still waits on Brian's Allow is withdrawn as
his own refusal (Workers' asks record, the path Refuse takes), one he
already allowed stays; the run's worker is archived, its grant revoked, and
the run archived (`isArchived`), neither drawn nor published again. The
answer names the run, the asks withdrawn and those already allowed; Day
puts the run's friction back in Needs you as a proposal of its own, so
the issues are never discarded.

```
memory ← report · brief · view ← station
settings · presentation beside · region (the page) and desk over the draw, marks between them · tend.view wraps the desk
```

- **memory.ts** — `Finding {question 1..7, subject, what, since, severity
  low · medium · high}`, `Edit {criterion, current, proposed, cases}`, `Fact
  {tags, sentence}`, `Report {findings, edits, facts}`, `Run {id, at, session,
  report, discarded, discussions, subjects}` — `discussions` the session
  discussing each finding by its index, `subjects` the url the ledger gave
  each subject in the window (a subject without one is absent; an older file
  reads back with neither) — and the file's `State {runs}`
  (`retrospective.json`, version 1, newest run first — the order every
  reader trusts). `WINDOW` is seven days ending a day ago. `findingIdOf(run,
  index)` / `findingKeyOf(id)` are the finding's id as the page draws it and
  the desk keys on: `<run.id>:f<n>`; `editIdOf` the edit's, `<run.id>:e<n>`.
  `findingNamed(state, id)` answers the run, the finding and its index, or
  null. `reportedOf(run)` is the report or `EMPTY_REPORT` — a run still
  without one reads as having found nothing. `withRun(state, run, change)`
  is the state with one run changed; `discussionOf(run, index)` /
  `discussing(run, index, session)` read and remember the session on a
  finding, so no reader spells the file's key.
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
  per line (`- day · station · lane · subject (url) · landed|held · why · at
  stamp`), the report as its last word — its input a JSON object, never a
  JSON string, the shape shown inline. `windowOf(now)` and `withinWindow`
  cut the seven days ending a day ago. `discussionBrief(finding, run,
  settings)` is a discussion's goal: the finding in full (its subject with
  the ledger's url), the seven questions, the run's whole report, the world,
  and the standing instruction — a ticket in this repo's
  `backlog/<area>/issues/`, one in ai-sharing, or a fix, decided with the
  person. No name inside.
- **settings.ts** — `RETROSPECTIVE_*` with the Backlog's words as defaults:
  `repo` (GitHub's `owner/name`, read off the managed repository's origin),
  `workspaceRepo` (the clone the worker works in, so `gh` finds the repo),
  `team`, `productChannel`, `alertChannel`, the state path
  (`retrospective/retrospective.json` under the roster root).
- **view.ts** — the draw: `runs` newest first, each `working · reported ·
  gone` with its findings (each with `url` when the ledger gave the subject
  one and `discussion {id, state working · returned · gone}` when a session
  discusses it), its edits (with `isDiscarded`) and its facts, and the
  window. `stagedFindingOf(draw, key)` finds a desk's finding and its run.
  Nothing here reaches node.
- **presentation.ts** — the severity as a chip's tone and word (`Low`
  neutral · `Medium` amber · `High` red — never a state dot), the seven
  questions' short names, the run's dot and word (`working` live, `reported`
  the quiet ✓ `Reported · 2 findings`, `gone` silent `Gone · session no
  longer on the daemon`), the discussion's, the proposal as the markdown a
  person files under `.scratch/criteria-proposals/<date>.md`, the shell's
  subtitle (`2 runs · last 2026-09-15 · running`).
- **region.tsx** — the page over the draw: Run in `RegionActions`; the Runs
  plate, one line per run (`day · dot · word`), the newest open — the row's
  press selects the run and opens its worker beside (a gone run only
  selects; `doorTo(run, stage)` is that press, or null); the run's word with
  a door to its worker (**Open**); a reported run's Findings plate — one
  line per finding, the worst first, `severity · Q<n> · subject · what ·
  since · discussion`, the whole row the press to the finding's desk
  (⌘-click as a tab), its chip tracks fixed so every row's subject starts
  on the same line; one card per proposed edit that stands (the criterion,
  the line as it stands struck through, the new line, the cases) with
  **Copy** and **Discard**; the Kept card listing the facts with their
  tags. Re-exports `Desk` and `FindingHead` from desk.tsx and `present`.
- **desk.tsx** — the finding's desk. `FindingHead`: the question as the
  eyebrow, the severity chip, the subject as a `Link` when the ledger gave
  it a url (plain text otherwise — none is ever built), what and since in
  full, the run's day. `Desk`, keyed by the finding's id: the head over the
  kit's `Composer` — the first words dispatch `discuss {finding, message}`,
  and the discussion's word stands in the header when one stands off the
  board.
- **marks.tsx** — what a finding wears on its row and at its head:
  `SeverityChip`, `DiscussionWord` (the discussion's dot and word), and the
  `EYEBROW` class the page's cards and the head share.
- **tend.view.tsx** — the view module: re-exports the page and `present`,
  and wraps `Desk` so a `session:<id>` key draws that worker's conversation
  (the run row's press) and a finding whose discussion stands on the board
  draws that session's conversation under `FindingHead` — the desk is the
  conversation; the region's own desk draws only until the first words have
  started one.
- **station.ts** — the only file that knows Tend. `run` (a person's, titled
  `Run retrospective`): reads both ledgers with `readLedger(["prs",
  "backlog"], since)` (the tests write real ledgers under a private state
  root — the seams are the worker's workspace and the clock), cuts the
  window, builds the brief and asks
  `findOrCreateSession` for the worker — the run still without a report is
  told again by mail; otherwise one background worker is delegated through
  `lib/profile-workers` in an isolated clone of `workspaceRepo`, and a new
  run is filed above the old, remembering the window's subject urls.
  `discard {run, edit}` (a person's) drops one proposed edit and keeps the
  report. `discuss {finding, message}` (a person's, the desk's composer):
  one session per finding — the one remembered on the run when it stands or
  comes back from the archive is told the message (prompted while its turn
  runs, mailed and revived otherwise); otherwise one frontline session is
  delegated with `discussionBrief`, which ends with the message, named
  `Discuss · Q<n> · <subject>` and remembered — answering `{session, how}`.
  `report` (the worker's; refused for a person, for a discussion and for a
  session on no run) files the run's report and redraws. The loop (60 s)
  draws the file and starts nothing.

## Post as PR

v1 ships the card with the diff and a **Copy** press: the proposal copies as
the markdown a person drops into `.scratch/criteria-proposals/<date>.md` and
opens a pull request from. Opening the PR from the daemon would need a
checkout of the repository the criteria live in (this one, not the ledger's
repository the worker clones) and a branch of its own — a day of plumbing
for a press that is pressed once a week, so the person's own `gh` does it.

## Discuss

A finding is a row; its desk is its conversation, like a PR's. Opening a
finding shows the head and a composer at once and spawns nothing; the first
message is what starts the session — cloned and briefed with the finding,
the run's whole report, the seven questions and the message as its opening
words — and leaves what to do to the conversation: a ticket in this repo's
`backlog/<area>/issues/`, one in ai-sharing when the finding is about the
setup, or a fix. Once the draw carries the discussion the desk draws that
session's conversation under the same head; a message sent before it does
reaches the same session, never a second one. The row wears the
discussion's dot and word while it stands. The
worker's first report once failed `input: must be object` for passing a
JSON string — the brief's contract now says so; the wire (Pi's parameter
schema) still refuses a string before the station sees it.

## Runs

Every press is a run: `run-<iso>` with the session it spawned. Runs are
listed newest first with the day and what they found; a run whose worker
left without a word reads `gone` and stays on the list. Run again after a
report starts a new worker; Run while one is on it tells that worker again.

## Tests

- `report.test.ts` — what decodes, what is refused by name.
- `brief.test.ts` — the ruling verbatim, the window, the ledger line, the
  brief's order, the report contract's shape, the discussion's brief, no
  name inside.
- `tend.station.test.ts` — the station over a private state root that holds
  both ledgers as `lib/ledger.ts` wrote them (`testing/ledger.ts`): Run
  spawns one worker whose goal carries the window's four records and not the
  one filed last night; Run again tells the same worker; the report filed
  and drawn with the ledger's urls; the first words one session per finding
  and later ones the same session; Discard;
  the file read back by a fresh station, with and without discussions.
- `tend.view.test.tsx` — the page per situation, the finding's desk, the
  wrapped desk on a session key.
- `../../source-collection.test.ts` — the view bundle collects without a
  tend value.
