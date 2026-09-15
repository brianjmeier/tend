# Tend vocabulary

The words this repo uses for its own machinery, and — more usefully — the pairs
that look alike and are not. Add a term here when you catch yourself explaining
one twice.

This glossary covers the authored Tend workflow. Product-specific domain
vocabulary belongs in the relevant repository.

---

## The two "depths" — one of which is no longer called that

These were the same word for years and are unrelated concepts. One has been
renamed; the entry stays so the collision is on the record.

### Worker depth — how far down the delegation tree

`WorkerSummary.depth`, `depthOf()`, `depthLimit`
(`lib/worker-delegation.ts`)

A **small integer counting levels of delegation.** A Worker a context launches
is depth 0. A Worker that one delegates is depth 1. `depthLimit` is a ceiling on
the depth a Worker may reach — `prs` sets `1`, meaning "review lanes may cut
specialists, and specialists may not cut their own." `pr-reviewers` omits it and
keeps its documented "no subreviewer limit."

This is the only thing "depth" means in Tend now.

### PR detail — the second tier of facts about one pull request

`PrDetail`, `createPrDetailReader()`, `readDetail`
(`contexts/prs/internal/pr-detail.ts` — was `PrDepth` / `lib/prs/pr-depth.ts` until 2026-08-18)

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
- **Draft** — a completed review awaiting Brian in **Your call**. It holds the
  lease until Post or Discard. It is not a GitHub draft PR.
- **Ledger** — the durable history of settled reviews. It records outcomes, not
  in-flight state; the board is the single authority for what is in flight.
- **Digest** — the market read's rows (`ReviewDigest`), the name kept from the
  watchdog feed it replaced on 2026-08-28.
- **Lease** — a cross-repository claim on a PR, honoured by every developer's
  reviewer, so two people never review the same PR at once. Held in
  `example-org/ai-sharing`, TTL 30 minutes, renewed on the cadence tick.
- **Request** (`lib/requests.ts`) — how one context asks another for work,
  never by calling it: context A's code opens a durable request in B's inbox
  (`requests(to).open(kind, input, {id, from})`), B's own tick reads
  `pending(kind)` and `settle`s it with a result or a refusal, A's tick reads
  `status(id)` back and `forget`s it. One directory per receiving context under
  `$XDG_STATE_HOME/tend/requests/<context>`, one JSON per request, idempotent by
  id, alive across restarts. Internal plumbing only — no action ever hands a
  request to an agent; `babysit`, Backlog's Start and PRs' merged → done are
  built on it.
- **Ask** (`lib/asks*.ts`, `docs/asks.md`) — a question with an answer slot:
  who asked (a session), whom (`you` · a ticket · a Slack thread; a session
  recipient is L7's), about what (a ref, `{kind, id, url?}`), and what came
  back. One durable file shared by every context that mounts it,
  `$XDG_STATE_HOME/tend/asks.json`, settled by id, once. An ask to you is the
  row's `Asks you` with the attention dot, answered on the row through
  `AskAnswer` (a confirm as Yes · No) by the context's user-only `answer`, and
  delivered to the asker as mail; on a ticket or a thread it is a wait
  (`Asked on THE-1` · `Asked #product`), answered by the ticket's next comment
  or Brian's paste. The Backlog files no `question` report — every question
  from a Backlog worker is an ask.
- **Delegation** (`lib/delegate-requests.ts`) — the `delegate` request: a
  context asks Workers for a Worker of its own (the Backlog's builder). Workers'
  tick launches it as its own — clone, roster, lifecycle — and answers with the
  slot; the asking context finds the session through Workers' roster and never
  speaks to, stops or reaps it.
- **Handoff** (`lib/pr-babysitting.ts`) — the `babysit` request: a Worker that
  opened a PR asks PRs to watch it from the same session and checkout. The
  source context compacts and moves the session; only PRs binds the watch and
  settles the request, which then stands as the PR's reservation.

---

## Words that mean something narrower than they sound

- **Dry run** (`dryRun`, `PRDECK_DRY_RUN`) — gates **autonomous** work only: the
  pilot's launches and cron parking. Every button Brian presses is live
  regardless, including ones that push branches and post reviews. Unset means
  dry; an explicit `0`/`false`/`no`/`off` arms it.
- **Review publication** — the snapshotted contract for a review round:
  **Agent decides**, **Auto post**, or **Ask me**. Workers never publish
  directly; the context either posts the validated report or parks it for Brian.
- **Worker** — a bounded LLM session the context owns. The context is the
  orchestrator; a Worker never decides what work exists.
