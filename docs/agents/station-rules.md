# Station rules

How Brian's stations (`examples/stations/brian/`) decide. Read this before you
change what a row says, which plate it sits on, what a press does, or when a
lane starts work. Paths below are under `examples/stations/brian/`.

"PRs" below is the engine in `lib/pr-station/`, which the two stations `fixers`
(Brian's own pull requests) and `reviewers` (everyone else's) run as thin entries;
`lib/pr-station/side.ts` says which PRs, lanes and actions each has.

A decision has one shape: **facts → one total table → a row that carries its
`why` → a view that renders the row.** Station code never chooses a branch with
`if` over a fact the table could read, and a view never decides anything.

## The pieces

| Piece | Where | What it gives you |
|---|---|---|
| `engineFor<F>()` | `lib/rules-engine/table.ts` | `check`, `wait`, `refuse`, `guard`, `branch`, `otherwise`, `table`, `show`, `gate` over one facts type `F` |
| `show(table, facts)` | same | `{ value, matched, passedOver }`: the first row whose checks all pass, plus every row passed over with the check that failed it |
| `gate(checks, facts)` | same | `open` or `held` with the first failing check as a `Refusal<K>`, and evidence for every check |
| `obligations(rows, unless, assignmentIdsOf)` | `lib/rules-engine/ledger.ts` | what a lane owes from facts, or one `suspended` reason that holds all of it |
| `begin` · `complete` · `abandon` · `continueCredit` · `reopen` | same | the ledger: who was assigned what, and what was credited where |
| `effect` · `settle` | `lib/lanes/store.ts` (`makeLaneStore`) | a manual external write that is claimed, run and credited; and its interrupted twin closed from evidence |
| `rule` · `wait` · `memoryRules` | `lib/rules-engine/rules.ts`, `lib/lanes/lane.ts` | the named checks a lane runs before it starts a worker |
| `trace` · `traceRule` | `lib/rules-engine/trace.ts` | a result and the reads made while evaluating a predicate and its declared skip |
| `wouldOpen` | `lib/rules-engine/would-open.ts` | bounded search for declared move sequences that start owed work |

`lib/rules-engine/README.md` and `lib/lanes/README.md` say how each behaves.

## Authoring checks and debt

Write plain pure TypeScript predicates: one expression over the subject and
caller input, with a name and a reason when the check fails. Named helpers may
derive values with local statements and branches. Build clock, random and
external facts through injected IO before evaluating a rule.

Use `rule` for a refusal and `wait` for a condition that can clear while the
lane waits. A press that skips a restriction is declared once with the lane
layer's `skipOnPress(check)`, or `pressSkip(subjectOf)` for an adapted subject.
The engine applies that declaration and explain marks it `skipped: "press"`.
Keep a press in a predicate when it means a new request or an explicit handover.

Use obligation rows as the source of owed work. PRs' fix rows in
`lib/pr-station/obligations.ts` select events and convert each to an id and reason.
Fix admission and the parent wait ask whether any row has events; they do not
construct identities. Review admission asks whether a review is wanted.
Review debt separately accounts for requests against the frozen assignment
cutoff. Backlog's Start debt uses the spec evaluation from its source and ledger.

Reads are recorded by running the check, with array lengths and actual facts
roots preserved in evidence. PRs' explain shows these reads with lane and row
results, debt and receipts. There are no generated read files or reads CLI.
`wouldOpen` tries state-changing sequences up to a required depth, retaining
move preconditions and lanes held by nothing owed. It skips unchanged states
and sequences covered by an opening, never moves merely irrelevant to current
reads. PRs uses depth 2 for its declared switch changes and presses.

## Five rules every change keeps

1. **Decide in a table.** `bun run check-station-rules` passes only at zero.
   It refuses, in station code outside `lib/`: `.holds(`, `SITUATIONS.find`,
   `?? SITUATIONS[`, `selectSnapshot(`, `evaluateSnapshot(`, `plate: "`
   outside `view.ts`, `.plate` in a PRs `.tsx`, and `Record<Plate,` or
   `Record<NonNullable<Press>,` outside `view-presentation.ts`. Do not find a
   spelling the checker misses; add the row.
2. **Every row says why.** A PRs `Row` carries `why` (`show`'s `passedOver`)
   and `whyNot` (the refusals a press would meet). `isRow` in
   `lib/pr-station/presentation.ts` rejects a draw without `why`. The state dot
   and the desk card show each line as "not *Fix ready*: no fix held"
   (`Why` in `lib/pr-station/line.tsx`).
3. **"Already done" comes from the source or this build's ledger.** Never from
   a field an older build left in memory. A file without the rules ledger is
   refused (`decodeState` in `lib/lanes/memory.ts`) rather than guessed at.
4. **A write to the outside goes through `effect`.** If it can be interrupted,
   `settle` closes it with the same `Effect` object, re-derived, never a bag
   of callbacks.
5. **Tests assert what a person sees or what a station does.** A row's
   plate, headline, press and Why, or a worker started or not. Never ledger
   internals or rule names.

## An agent's own space

A station assists the agent; it never takes over what the agent owns (its
board, its files). When a station must keep something true there, it offers a
tool the agent delegates to, and the agent stays the owner. Workers' workflow
tool is the model (`stations/workers/workflows/README.md`): the agent calls
`defineWorkflow` or `planTasks` with the structure, Workers draws it marked
`drawnBy: "workers"`. An arrow the agent erases is read as a removed edge
(drawn back, with a note, only when a stage would hang off nothing); its next
draw puts back any other shape the agent changed by hand and says so. Nothing refuses the agent's own edits, and guidance says
"use X's tool; it does Y for you", never "draw this yourself".

## Agents see work, not routing

If code can decide it, code decides it. An agent is asked only what needs
judgment: the work itself, and whether a finding changes the scope or design
of the solution. Everything that makes the flow work stays in the stations.

- **Hand off to a role, never to an agent.** A self-reviewer hands its review
  "back to Workers"; a Worker hands its change back "for self-review". Neither
  knows or picks who receives it.
- **The receiving station resolves it.** Workers finds the Worker bound to the
  subject. With none, it hands the work to the Lead Worker, which finds or
  starts one, and Workers records the binding, so the next round resolves
  directly. The same holds for every station-to-station hand-off.
- **Routing state lives in station state.** Bindings, rounds, who-owes-what:
  in the station's ledger or roster, never in a brief, a skill, or an agent's
  memory. Nothing works only because an agent remembered something.
- **The agent never sees the plumbing.** A brief carries the work and the way
  to hand it back by role. It names no session, no lane and no fallback.
- **Test it from both ends.** The work reaches the right agent, the fallback
  reaches the Lead once, the next round skips the Lead, and no brief or report
  carries a routing identity.

**Recipe: a review loop.** A produce-then-review flow with rounds is
`lib/revision-loop`, not a new lane pair's own counting: count rounds with
`roundsIn`, read the stage with `stageOf`, say it with `loopHeadline` over your
nouns, and write the revise brief with `reviseOrAsk`. The producer is handed
the findings by role; the station keeps the routing.

## Registries: plates and presses

PRs keeps one registry each in `lib/pr-station/view-presentation.ts`:

- `PLATE`: per plate `{ label, sidebar, folded, leadsPage, order }`; a plate with `leadsPage` stands first in its tier, ahead of every project cell (`lib/inbox.ts`). `Plate` is
  `keyof typeof PLATE`; `PLATES` (sorted by `order`) and `perPlate` derive
  from it, and the page, sidebar, folding and test boards read those.
- `PRESS`: per press `{ label, icon, verb(pr) }`, made with `press(...)`.
  `Press` is `keyof typeof PRESS | null`; `leadOf` and `VERB` read it.

The registries live in `view-presentation.ts`, not `view.ts`, because the UI
bundle imports that file and must not pull `view.ts`'s daemon code.

**Recipe: a new plate and press.** Add one entry to `PLATE`, one to `PRESS`,
and one row to `SITUATIONS` in `lib/pr-station/view.ts` at the place in the
order where it should win. Add a check only when no existing fact answers the
question; put it beside the others in `view.ts` (`on(name, reason, holds)`)
or `rules.ts`. That is the whole change: no `.tsx`, no new map keyed by plate
or press, no function besides `rowOf` reading the new plate. A press's `verb`
names a station action; if the action it needs does not exist yet, that is a
second change (an action in `station.ts` and the store), not part of showing
the row.

Backlog has not moved to registries: its `PLATES`, `PLATE_LABEL` and
`PRESS_LABEL` are separate records in `stations/backlog/view-presentation.ts`
and its `SITUATIONS` is a `pick` list in `view.ts`. Keep a Backlog change in
that shape until the station is ported.

## The hard cases

Each case is a decision that once escaped a table. The recipe is what to do
when you meet it again; the example is where it lives now.

**1. A fact from another subject** (a PR's parent). Read it where the facts
are built, not inside a row. Example: the PRs store links `pr.parent` when
it builds the subjects (`lib/pr-station/store.ts`), and `isParentNotOwingFix`
in `lib/pr-station/rules.ts` waits on it.

**2. "Already done" left by an older build.** Delete the fallback. What is
done is the source (Backlog: the spec marker comment, `hasSpecOnTicket`; a
ticket in Now) or the ledger this build wrote (`evaluateWork` in
`stations/backlog/policy.ts`, `standingOf` in `lib/pr-station/policy.ts`). A
file from an older build is refused and renamed away by the person (the
station READMEs say how), never migrated by guessing.

**3. A value frozen at the moment work was assigned** (the review cutoff).
Capture it as an extra id on the assignment and read it back from the ledger.
Example: `assignmentOf` in `lib/pr-station/policy.ts` adds
`external-review-cutoff:<time>` the first time a review is assigned at a head;
`cutoffOf` reads it and throws on a malformed one.

**4. An id that only exists once work starts** (a manual review). Owe a
`minted(prefix)` id; the lane runtime mints `prefix + assignmentId` when it
captures the assignment (`mintedIds` via `lib/lanes/bridge.ts`). Never read
`nextAssignment` in station code. Example: `manualReview` in
`lib/pr-station/obligations.ts`; Backlog's manual restart in `evaluateWork`.

**5. Extra ids only on the first assignment.** Decide it in the station's
`assignmentOf`/`assignmentFor` from the ledger (is there any assignment at
this route and scope?), not in the obligation rows. Example: the cutoff id in
case 3.

**6. A report's outcome decides how the ledger is credited.** The station's
`accounting.outcome(subject, outcome, assignment)` returns `none`,
`retain { phase }`, `complete { scope }`, `reopen { routes, nextLane }` or
`redo` (the assignment's own route is reopened, so its obligation is owed
again). Keep it a pure function of the outcome and the assignment. Examples:
`makeStore` in `lib/pr-station/store.ts`; Backlog's `redo` for a failed
builder on a ticket that builds once specced (`stations/backlog/store.ts`).

**7. An async check with compensation** (the ADR push verified against
GitHub). This is effect sequencing, not a decision: it stays plain code in the
station's `settle(pr, report, filed, io)`, and it returns an outcome (a
`question` when the evidence does not match) rather than throwing.

**8. Recovering an interrupted write from what the source shows.** Re-derive
the `Effect` that ran from the stored claim and hand it to `core.settle` with
`{ kind: "verified", result }` or `{ kind: "absent", why }`. `settle`
recomputes the intent and refuses an effect that is not the one that ran, so a
different effect on the same lane (Keep over an interrupted spec post) is
refused before any credit. A person never presses for this: each pass checks
every claim that is "uncertain" and not running, once the attempt is over. A
match settles it; an absent write is freed with `core.retract` (or
`reconcileReport` with `retry-if-uncertain`) so it happens once more; a
mismatch leaves the claim and puts a plain note on the row. Example: `verify`
in `stations/backlog/store.ts` (`postSpec` re-derived from the claim's payload,
`matchingSpecCommentOf` as the evidence); `verify` in
`lib/pr-station/store.ts` (`postedReview` with `reviewOnGitHub`).

**9. A row that must lose to a later fact** (a worker that is running but
held by its own sub-Worker). Add a check to the earlier row and a row after
it; never patch the chosen row afterwards. Example: `Fixing`, `Reviewing` and
`Self-review` carry `notHeld`, and `Waiting on its sub-Worker` follows them in
`SITUATIONS`.

**10. A headline built from a list** (what a pending press waits on). Compute
the list from the same lane rules (`waits(lane.rules, pr, me)`) and join it in
the row's `said`. Example: `pendingHeadline` in `lib/pr-station/view.ts`.

**11. A branch that hands its caller a value** (which database to reuse).
Make the check a `guard` so the branch's `value(f)` receives the narrowed
facts; never look the value up again or assert it non-null. Example:
`PLACEMENT`, `READINESS` and `CONFIGURATION` in
`stations/pantry/lease-policy.ts`.

**12. More hold kinds than refused/waits** (a repository missing, a
blocker, a backlog …). Use `refuse(name, hold, reason, holds)` and
`gate<Hold>(checks, facts)`; the caller switches on `refusal.hold`. The
one-hold shape of the same gate is `leaseAdmissionOf` in
`stations/pantry/lease-policy.ts`.

**13. A fact that outlives one read** (the review provider's wall). It must
come from injected time, not a clock read in the rule. Today
`lib/pr-station/store.ts` supplies `providerWallUntil` on the subject, and
`isProviderUp` compares it with the lane's `readAt`. Keep a new fact like this
in the facts the store builds from its injected IO.

**Suspension (self-review waits for the fixer).** When one lane must wait for
another's work, put the condition in `obligations(rows, unless, ...)` as a
`Suspension` and pass the assignment ids it waits on. The row then reads
"self-review waits: fix owed (assignment 7)", and a fixer reaped at the
ceiling releases it. Example: `SELF_REVIEW_OWED` in `lib/pr-station/policy.ts`.

**14. A session that must not do what its tools allow** (a first-line fixer
pushing). Do not ask it in the brief alone: wear a ref on the session from
the lane that spawns it, and have Safety refuse the act for anything
wearing it or delegated by it. The station that put the ref on is the one
that takes it off. Example: `commits-only` from `startWorker` in
`lib/pr-station/lanes.ts`, refused in `stations/safety/station.ts`.

**15. A step owed between two lanes** (the second pass after the first
line). Record the hand-off in a station file and owe it as an obligation
while the first lane's assignment is held, so the second lane's rules can
see it. Example: `secondPassObligations` and `isSecondPassOwed` in
`lib/pr-station/second-pass.ts` and `rules.ts`.

**One assignment per route and scope.** `begin` throws when an `assigned`
assignment already stands at the same route, scope and current generation.
To start over, `reopen` the route first (`reopenRoute` on an `Effect`, or a
press's `reopen`); never work around the throw.

## What guards this

| Guard | Run |
|---|---|
| No decision outside the engine | `bun run check-station-rules` |
| Every state shows one row; a passed-over row names the check that failed it; a press is refused only by checks it can see; no silent stall | `lib/pr-station/properties.test.ts` over `lib/pr-station/testing/` |
| One tick reads the ledger four times per PR (fix, review, verdict, follow-ups) | "one tick enumerates the ledger four times per PR" in `properties.test.ts` |
| The self-review suspension and the thread-edit wake | `lib/pr-station/ticks.test.ts` |
| `begin`, `reopen`, `settle` | `lib/rules-engine/index.test.ts`, `stations/backlog/backlog.test.ts` |
