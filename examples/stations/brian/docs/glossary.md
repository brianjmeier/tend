# Tend vocabulary

The words this repo uses for its own machinery, and — more usefully — the pairs
that look alike and are not. Add a term here when you catch yourself explaining
one twice.

This glossary covers the authored Tend workflow. Product-specific domain
vocabulary belongs in the relevant repository.

## The two "depths" — one of which is no longer called that

These were the same word for years and are unrelated concepts. One has been
renamed; the entry stays so the collision is on the record.

### Worker depth — how far down the delegation tree

`WorkerSummary.depth`, `depthOf()`, `depthLimit`
(`lib/worker-delegation.ts`; `depthOf` lives in its sibling `lib/worker-projection.ts`)

A **small integer counting levels of delegation.** A Worker a station launches
is depth 0. A Worker that one delegates is depth 1. `depthLimit` is a ceiling on
the depth a Worker may reach — `prs` sets `1`, meaning "review lanes may cut
specialists, and specialists may not cut their own." A station that omits it
sets no limit.

This is the only thing "depth" means in Tend now.

### PR detail — the second tier of facts about one pull request

`PrDetail`, `createPrDetailReader()`, `readDetail`
(`lib/pr-station/internal/pr-detail.ts` — was `PrDepth` / `lib/prs/pr-depth.ts` until 2026-08-18)

**Not a number and nothing to do with delegation.** It is the per-pull-request
facts the market feed does not carry: per-check CI and the names of failing
gates, merge conflict, approvals at the current head, which reviewers have
requested changes, the merge queue entry, the head and base branch names, and
whether the PR is cross-repository.

It is called the *detail* tier because it stands opposite the *market* tier: the
market is every PR seen shallowly and cheaply, the detail is one PR seen fully.
Reading it used to cost a GitHub call per pull request. It no longer costs
anything: the market read carries every field, so the tier is a projection of the
feed row and a missing field is a loud failure, not a cue to go and read GitHub.

**Why it was renamed:** `depth` in the delegation sense is a number of levels;
`depth` here meant "more detail about one subject". Sharing the word invited
exactly the substitution it eventually got — "can't we just use the workers'
depth?" No: they are not the same kind of thing, and one cannot stand in for the
other.

---

## The three tiers of pull-request fact

Ordered by what they cost and how fresh they are. Confusing them is the other
easy mistake.

| Tier | What | Source | Cost | Freshness |
| --- | --- | --- | --- | --- |
| **Market** | Every open PR, seen shallowly | Tend's own GitHub search (since 2026-08-28) | One search + one checks batch for the whole board | Adaptive: a minute after change, up to four minutes while quiet; the next tick after Brian acts |
| **Detail** | One PR, the review-side facts | The market row's fields, and nothing else | Free — it is a projection | As fresh as the market read |
| **Landing** | One PR, the merge-side facts | GitHub, per PR | One call | Read at the moment it is needed |

**Detail** answers *can this be reviewed, and from which branch* — it is what
picks the review clone's branch. **Landing** (`LandingFacts`, `readLanding`)
answers *can this merge* — state, mergeability, merge state status, whether
auto-merge is armed, queue position. They overlap on the merge queue and are
still different questions asked at different moments.

---

## Words for work in flight

- **Price ceiling** — a station's `models.maxInputPerMillion`: the most a
  model may cost per 1M input tokens to run in that station's sessions. A model
  with no price is over every ceiling. Not the account's usage budget, which
  a fallback rung moves around; the ceiling refuses the model itself.
- **Lane** — the drawn region a review appears in. Never the record. The record
  is an `ActiveReview`; "lane" is where you see it.
- **Launching** — a review whose intent is written down but whose Worker has not
  been adopted yet. It exists so a crash between the spawn and the record cannot
  produce a second review of the same PR.
- **Fold** — one queued unit of fixing work on a pull request, of three kinds:
  stack rebase/conflict, CI, or the PR's combined outstanding review threads. A
  writable branch has one writer, so folds are a **queue and never a fan-out**
  — a branch rewrite runs first and alone.
- **PR stack tree** — the branch dependency graph among open same-author PRs:
  a PR's base branch names its parent PR's head branch. It is a tree, not the
  fix lane's “fold stack”: a parent may have several children, each child has
  one parent, and each child rebases onto that immediate parent. Tend uses one
  topology for visual nesting and base-before-child fixing.
- **Draft** — a review, a spec or a write a worker **held**: it waits on the
  desk under **Needs you** until Post or Discard. It is not a GitHub draft PR.
- **Land** — a worker's finished work taking effect without a person's eyes
  on it first: a fix is pushed, a review is posted, a spec is commented on
  the ticket, a pull request is opened. The worker decides, by the landing
  judgment (`lib/landing-judgment.ts`, one prompt in every lane brief), and
  files its report with `land: true` and one specific sentence `why`. The
  row says the reason (`Pushed · <why>`, `Specced · <why>`); prs gathers
  landed rows under the **Landed** plate until the next head. Never a
  setting: the rail (`off · on`) says whether a lane starts, never what its
  worker may finish.
- **Hold** — the worker's other answer: the work is done but waits for a
  person. A fix is committed and not pushed (`ready`, lead **Push** → the
  station pushes the prepared commit itself); a review or a spec is filed with `land: false`
  and waits as a draft (lead **Post**); a build's branch is pushed and the
  pull request not opened (`ready`, lead **Open** → `Open the pull
  request.`); a Backlog write (`comment` · `create` · `split` · `update`)
  carries `hold: <why>` and waits as the ticket's one proposal. The row says
  `<state> · held: <why>` — the worker's reason, in its words. The judgment
  names seven holds: it reaches someone · bigger than the ask · you disagree ·
  the evidence is thin · CI has not finished · the first time · a question is
  open.
- **First line** — the session that starts a fix: a new one runs on the
  setup's `firstLine` model, wears **commits-only**, commits, and files
  `committed` (its last commit) or `escalate` (what it tried, why it
  stopped). It never pushes.
- **Second pass** — one fresh session in the first line's clone that reads
  its work, takes it over where it is not good, and files `second-pass`
  with the commit the station pushes, its landing judgment and its thread
  replies. Nothing goes back to the first line.
- **Commits-only** — the ref the Fixers lanes put on a first-line or
  second-pass session (and on a Worker Fixers adopts). Safety refuses any
  push from a session wearing it, or delegated by one. To-workers takes it
  off.
- **Seat** — a named kind of session a station declares, with its own fence
  and ladder. Fixers and Reviewers each seat their lead there.
- **Ledger** — the append-only record of every landing and hold
  (`lib/ledger.ts`): `{at, station, lane, subject: {id, url, title}, stamp,
  land, why, session}`, one JSON line per record in
  `$XDG_STATE_HOME/tend/ledger/<station>.jsonl`, written by the lane store
  the moment an outcome carries a landing. Read with `readLedger(stations,
  since)`, oldest first. It records decisions, not in-flight state; the
  board is the single authority for what is in flight. (Before 2026-09-15 the
  word named the old reviewer's history of settled reviews.)
- **Retrospective** — the loop that tunes the landing judgment
  (`stations/retrospective/`, manual: a **Run** press). One worker reads the
  last seven days of both ledgers — never a record younger than a day —
  and what happened since on GitHub, Linear and Slack: a reviewer who caught
  what we missed, a revert, a decision of ours a person later changed, a
  builder's gap, a scope blown past. It files findings against the seven
  questions, proposes edits to the criteria (quoting the line, the new line,
  the cases) for a person to post, and writes missing facts to shared memory.
  It never edits the criteria itself. The page: the **Runs** list (one line
  per press, the day and what it found), the **Findings** plate (`Q<n> ·
  subject · what · since`, the severity as the dot), one card per proposed
  edit with **Copy** (the proposal as the markdown a person files under
  `.scratch/criteria-proposals/<date>.md`) and **Discard**, and the **Kept**
  card listing the facts. Run while a worker is on it tells that worker
  again; Run after a report starts a new run.
- **Digest** — the market read's rows (`ReviewDigest`), the name kept from the
  watchdog feed it replaced on 2026-08-28.
- **Lease** — a cross-repository claim on a PR, honoured by every developer's
  reviewer, so two people never review the same PR at once. Held in
  `example-org/ai-sharing`, TTL 30 minutes, renewed on the cadence tick.
- **Request** — how one station asks another for work, never by calling it:
  Tend's own durable request (`tend.requests.*`, SDK-08). The sender opens it
  (`tend.requests.open({ to, kind, input, id })`), the receiver finds it in
  `ctx.requests` on its next pass and settles it with a result or a refusal,
  the addressed station can update or clear a one-line progress note with
  `tend.requests.progress({ id, note })`, and both sides read it on the pending
  outcome. The sender reads the outcome in `ctx.asked` and forgets it. The daemon holds
  it (restart-safe, idempotent by id, the sender stamped from its credential)
  and Tend shows each station's waiting count. `lib/request-pass.ts` is the
  one shape the protocols take per pass (the verbs and the props); `babysit`,
  and Backlog's Start (`lib/delegate-requests.ts`) stand on it. `lib/legacy-requests.ts` carries the on-disk queue that stood
  before (`$XDG_STATE_HOME/tend/requests/<station>`) into the daemon once.
- **Ask** (`lib/asks*.ts`, `docs/asks.md`) — a question with an answer slot:
  who asked (a session), whom (a ticket · a Slack thread), about what (a ref,
  `{kind, id, url?}`), and what came back. One durable file shared by every
  station that mounts it, `$XDG_STATE_HOME/tend/asks.json`, settled by id,
  once. Only a ticket or a thread is asked here: it is a wait (`Asked on
  THE-1` · `Asked #product`), answered by the ticket's next comment or Brian's
  paste on the row. A question to the person lives on the asking session's
  board (Tend's `sessions_ask`, the `tend-asks` widget); the station's `ask`
  refuses `to: you` and says so. Stations read a held session's board
  questions as `asks` on its props: Workers' row says `needs you` while one
  waits, the Backlog's ticket row says `Asks you` for its spec worker's. The
  station's user-only `answer` is how the person's double (the Lead) answers a
  Worker's board question; the person answers on the board. A station asks the
  person for itself the same way (a replacement's confirm), and gates on that
  question's answer. The board records who raised each question
  (`raisedBy: { kind: "station", stationId }`); Fixers reads that to find its own
  open questions on its lead's board and withdraws, each pass, every one no
  PR's ladder stands on.
- **Stalled** (Fixers, `progress.ts`) — an open PR of Brian's nothing moves and
  nothing it waits on explains. Each stall reason says whether it may ask
  Brian (`asks` on `STALL_REASONS`): gave up, station trouble, a refused report,
  a press that never started, the review bot down, a review past its window,
  nothing moving it. Fixer work (CI, conflicts, change requests, threads),
  drafts and leases never ask him; they show on the PR. A ready PR nobody
  approved or was asked to review is not stalled: it is *waiting for review*,
  with no deadline. A PR whose lease another session holds is waiting once the
  ladder asked that session when it lets go.
- **Delegation** (`lib/delegate-requests.ts`) — the `delegate` request: a
  station asks Workers for a Worker of its own (the Backlog's builder). Workers'
  tick launches it as its own — clone, roster, lifecycle — and answers with the
  slot; the asking station finds the session through Workers' roster and never
  speaks to, stops or reaps it.
- **Handoff** (`lib/babysit.ts`) — the `babysit` request: a Worker that
  opened a PR asks Fixers to watch it from the same session and checkout (the
  Workers action is `to-prs`; Fixers' inverse is `to-workers`). The
  source station compacts and moves the session; only Fixers binds the watch and
  settles the request, and the watch (`babysitting`, Fixers to itself) then
  stands as the PR's reservation until the session leaves Fixers' board. The
  sender is the daemon's stamp, never the input; a session archived, killed or
  deleted before Fixers took it withdraws its handoff (`babysit-withdrawn`).
- **Owed spec** (`stations/backlog/owed-specs.ts`) — the spec Backlog owes
  a ticket it filed for a `file-and-spec` request: in the `file` flow the
  ticket's project and notes (no session opens; its spec waits for Brian's
  Spec press), in the `build` flow the build to set up (project, notes, In
  progress, the build intent). A request stored with the retired `interview`
  flow files as `file`. It is
  written to `backlog.specs-owed.json` before the first try, so a restart
  carries it, and each tick tries the ones due with that tick's sessions.
  A try that fails waits one, two, four, then eight minutes on Backlog's
  clock; five tries in all. It drops once the spec starts, or once its
  ticket is done or gone. Not a spec worker's assignment: that is the Spec
  lane's, in the rules ledger.
- **Spec conversation** (`stations/backlog/conversation.ts`) — the session
  Brian specs a ticket in, opened only by his Spec press or New ticket,
  wearing `{kind: "spec-conversation", id}`. Backlog retires it (see
  **Session retirement**): its work is settled once its ticket is specced,
  done or gone. Archiving closes its open questions. It works read-only in
  the shared checkout, so it has no clone to hold unsaved work.
- **Session retirement** (`lib/session-retirement.ts`) — the one rule by
  which Backlog, Fixers, Reviewers and Workers archive their own dead sessions,
  each tick. A lead (`isLeadSession` in `lib/lead-ref.ts`: a station lead's
  `{id: "lead"}` ref, a project lead, or one among the leads) never goes, nor
  does a session waiting on an answer (a pending request or an open ask). A
  refused start goes at once: status `failed`, no turn ended, and nothing in
  its transcript (a first prompt that failed on a 429 or expired sign-in has
  the prompt in it, so it is not one). Otherwise a session goes only once its
  program has stopped (`alive` false) and either its work is settled or it
  has not moved for three days (`RETIREMENT_IDLE_MS`, from `lastActiveAt`,
  else `createdAt`). Settled is the station's word: Backlog's spec
  conversation once its ticket is specced, done or gone, and its builders'
  PR merged or closed; a Fixers or Reviewers worker once its PR merged or closed,
  or once the lane it ran landed and the PR's head moved past where it ran; a
  Worker once its PR merged or closed or its clone was reclaimed. "Merged or
  closed" is the last GitHub lookup since the session rested, so a reopened
  PR or a revived Worker is no longer settled. Only sessions the station's
  roster holds are retired, and on Workers none standing in an open workflow
  stage; a lock keeper or Upkeep's keeper is not on one. An archive that
  fails waits one, two, four … minutes, an hour at most, before it is tried
  again.
- **Unsaved work** (`lib/unsaved-work.ts`) — what keeps a due session from
  retiring: uncommitted files, a stash, or a local branch tip or detached HEAD
  that no remote branch tip and no known head reaches. A known head is the
  PR's current head, or a finished PR's last head, which GitHub keeps after
  the branch is deleted (fetched by its id when the clone lacks it). A
  shallow clone is read 200 commits deeper before a tip counts as
  unreachable. A clone git cannot read counts as unsaved, always in the same
  words. A kept session stands as one line on the station lead's **Unsaved
  work** board (`unsaved-work`, drawn by the station): its callsign, what it
  worked on, and what is unsaved. The line goes once the work is pushed or
  the session leaves, the page goes with the last line, and when another
  session becomes the lead the old lead's page goes. At most four clones are
  read at once; a clean clone is not read again until its session moves, a
  kept one again after an hour or when it moves.
- **Spec did not start** — the Backlog row for an owed spec that failed all
  five tries, under **Needs you**: `Spec did not start · <reason>`, the
  reason being Linear's or Tend's last refusal. Its press is **Retry**: the
  same flow from its first try, the build intent kept; a later give-up shows
  its own reason. It stands until the ticket is specced, done or gone.
- **Builds once specced** (`stations/backlog/builds.ts`) — a per-ticket
  setting in `backlog.builds-once-specced.json`, `{ticket, since, by}` with
  `by` one of `person`, `agent` or `filing`: once the ticket's spec lands, a
  builder starts on it even with Starting off, and a failed builder is asked
  again. A `file-and-spec` request in the build flow (a flake filing) sets
  it; Brian turns it on or off from the row (wrench / hand) on a ticket
  not done, not in review and with no live builder, and an agent he grants
  it to (as with Start) through the `buildOnceSpecced` action. The row, on
  the phone too, says `auto-build` with a wrench beside the title, and ⌘K
  lists the tickets under **Builds once specced**. It drops once the ticket is done or gone.
- **Turn end** (`TurnEnd`, core: `packages/protocol/src/wire-vocabulary.ts`;
  read by `lib/lanes/memory.ts`) — how a conversation's last turn ended, on
  its glance: `ended` (by itself), `interrupted` with `by: "person"` (the
  person stopped it from the chat) or `by: "tend"` (anything else: a station,
  a watchdog, the permission checker, an idle rest), or `exited` with the program's
  exit code. Core carries no workflow word; the lanes decide from it. A
  worker's report never decides failure: an `ended` turn that moved the
  subject's facts, or a person's `interrupted`, is no failure; a `tend`
  interrupt, a non-zero exit, a crash, a stall, a worker gone from the roster,
  or an `ended` turn that moved nothing since it was woken (a **strike**) is one.

---

## Words that mean something narrower than they sound

- **Dry run** (`dryRun`, `PRDECK_DRY_RUN`) — gates **autonomous** work only: the
  pilot's launches and cron parking. Every button Brian presses is live
  regardless, including ones that push branches and post reviews. Unset means
  dry; an explicit `0`/`false`/`no`/`off` arms it.
- **Review publication** — the snapshotted contract for a review round:
  **Agent decides**, **Auto post**, or **Ask me**. Workers never publish
  directly; the station either posts the validated report or parks it for Brian.
- **Worker** — a bounded LLM session the station owns. The station is the
  orchestrator; a Worker never decides what work exists.
- **Declared grant** — a `for: "session"` grant Tend mints itself from a
  station's `sessionCapabilities`, under an epoch starting `declared:` that no
  station may mint into. It lives only while its session is alive in the
  station that declared it: a re-declaration rewrites only the scopes that
  changed, and compaction drops a declared grant once its session is gone or it
  is revoked, unless a journalled call still names it. Not to be confused with a
  grant a station mints with `grants.mint` under its own epoch, which stays
  until revoked and leaves a revoked-epoch tombstone behind.
- **Lead** — the one agent conversation a station stands to see all of it and
  press on Brian's word (the Lead Worker, the Fixers lead, the Reviewers lead). One module
  (`lib/lead.ts`) configured per station (name, ref, actions, skill,
  subjects); never station-specific code. Its presses are fenced to what
  Brian named and act with his hand; its mail is just mail, as any agent's.
  ADR: `docs/adr/2026-10-15-the-lead.md`.
- **Relay** — an agent's mail reaching a Worker, as the roster records it
  (`relay`: sender, message, the Worker's conversation revision). Any agent's
  on the same station's board, lead or coworker; never the person's prompt, a
  station's mail, or mail between a Worker and its supervisor or children.
- **Talk-back** (`talk-back`) — when a Worker an agent mailed next rests, or is
  archived, its reply goes back to that agent, once per relay, across restarts
  (`lib/talk-back.ts`). Never answers the person or a station, and a
  talk-back never asks for another. Stays quiet for an asker the Worker
  already mailed after the ask: that mail is the answer, heard once. Not
  the supervisor's rest notice, which
  goes to the session that delegated a background Worker. A station's lead
  hears it too from another lead it mailed (`lib/lead.ts` `passTalkBack`);
  every lead, a station's or a project's, wears the `leads` ref, which
  `sessions.peers` lists; a project lead is heard by a station lead, and the
  reverse.
