# Split the PRs station into Fixers and Reviewers: build spec

Base: `feat/fixers-reviewers-split` at `c90dc5f9a`. All paths are relative to the
worktree root unless they start with `~`. `B/` means `examples/stations/brian/`.

## Summary

1. `stations/prs` becomes two stations, `fixers` (Brian's PRs) and `reviewers` (everyone else's).
2. The code stays one engine in `B/lib/pr-station/`. Each station is a thin entry that hands it a `PrSide`.
3. Fixers reads GitHub. Reviewers reads the file Fixers already writes (`last-read`), so one read pays for both.
4. A new fixer starts on DeepSeek and can only commit. It files `committed`, or `escalate` with what it tried.
5. Either way the station starts one fresh Opus session in the same clone, the **second pass**. There is no back and forth.
6. The second pass reads. If it's good, it goes out. If not, Opus fixes it itself in that session, and then it goes out.
7. No agent in the fix lane pushes; only the station does, one route for both cases. Safety refuses pushes in code from every fix-lane session, first pass and second, and any sub-Worker under them.
8. The second pass carries land-or-hold with a reason. ADR PRs always hold for Brian's own Push.
9. Core gains one generic idea, a **seat**: a kind of session a station spawns with its own fence and ladder. Leads use it.
10. Install: a small retiring `prs` station moves live sessions; each new station copies its half of the state once.

Order: P → A1–A5 → (B1, B2 alongside A) → B3 → C1–C5 → D → E1–E4. Nothing installs before E.
Sonnet 5.5 at medium builds every slice; Opus 5.5 at medium reviews each one. This is about who types this build: Fixers still default to DeepSeek at runtime.
Baseline counts are in "Gates". Some things I found differ from the brief; see "Corrections".

## Questions for Brian

None open. Brian's answers are D14–D18 under "Decisions taken".

## Corrections to the brief

- **`isFixHandledAtHead` no longer exists.** There are zero sites in the tree. Fix credit is now ledger receipts on `pr:<n>:fix` (`isFixedAtHead` in `stations/prs/policy.ts:66`).
- **The bot-round limit is not on this base.** It is in `468bf97f7` on `slice/gardens-boot`, and that commit is already mirrored and live in ai-sharing (`contexts/prs/bot-rounds.ts`). Slice P brings it in first.
- **Effort:** `xhigh` is the top name Tend's Pi adapter accepts (`packages/tend/src/programs/pi.ts:11`), but Pi clamps it to `high` for DeepSeek today (`pi-ai/dist/models.js:681`). See D16.
- **Pins already exist** (`ConversationPin`, `homeLadderOf`), but `pinRefusalOf` refuses a ladder that crosses the fence, and agents can reach pinning through station actions. A seat is still needed; it reuses `homeLadderOf`.
- **A push-block already half exists:** `pushRefusal` in `stations/safety/rules.ts:379` ("this child may not push"), driven by `.pi/permissions.json` inside the clone. The plan doesn't use it: the DeepSeek and Opus fixers share one clone, so a per-clone file can't tell them apart.

## Decisions taken

Cheap and reversible. Each is named so it can be overruled.

| # | Decision |
|---|---|
| D1 | One engine, `B/lib/pr-station/`, two thin entries (see "How code is shared"). |
| D2 | Fixers owns the GitHub read; Reviewers reads its published file. If Fixers stops, Reviewers shows the read's age and its lanes wait (`isCaughtUp`). |
| D3 | Read and write actions (`find`, `view`, `diff`, `edit`, `reply`, …) live only on Fixers. Reviewers' sessions call `actions.fixers.view`. |
| D4 | The second pass holds the land-or-hold decision, always with a reason (autonomy ruling: an agent still decides). DeepSeek just commits. |
| D5 | The second pass is not read again: it *is* the read. Brian's ruling. |
| D6 | One lane, `second-pass`, for both `committed` and `escalate`. They differ only by the handoff in its brief. |
| D7 | One push route: both passes commit and the second files; the station pushes the prepared commit. |
| D8 | The old PRs lead is archived, not moved. Both new leads open empty; the old transcript stays restorable. A `sessions.move` with a seat is not worth building for one session. |
| D9 | `PRS_*` environment names and the `lib/prs-settings.ts` file name stay. They name pull requests, not the station. |
| D10 | Clones are not moved. Live sessions keep their absolute `cwd`; new clones go to the new namespace; old clones are reclaimed as their sessions retire. |
| D11 | Self-review's own simplify push is unchanged: it is Opus, whole-PR, and not a fix (ruling 2). |
| D13 | `firstLine: null` changes only the fixer's model. The gate stays on the lane, so the flow is the same. |
| D14 | **Brian:** no skip for a rebase-only round. Its second pass gets a short `git range-diff` read. |
| D15 | **Brian:** "opus never tells deepseek to fix, Opus reads and takes over, is the second pass… There's no back and forth." No findings go back, no rounds, no read limit. |
| D16 | **Brian:** one real DeepSeek call approved to test `xhigh: "max"` on the cheapest prompt. The catalog entry is added only if it works (step in C5). |
| D18 | **Brian:** no agent in the fix lane pushes. The second pass wears `commits-only` too, and Safety blocks it. Sessions outside the fix lane are untouched. |
| D17 | **Brian:** the gate is on the fix lane, so a Worker moved to PRs is gated too. It wears the ref, commits, and a second pass follows. |
| D19 | **Brian:** the engine stays in `lib/pr-station/`. Every station's `lib` link now carries it: the transfer grows by 138 files and 2.3 MB per station, accepted. A station's stylesheet stops scanning all of `lib/`: it reads only the `lib` modules the view's bundle imports (A1 fix; `Bun.build` `metafile`). |
| D12 | `kit/panes.tsx:14` (`"prs"` is a pane icon word), `docs/redesign/*`, `docs/research/*`, old ADRs, and `tooling/maintenance/pi-*` keep the old spelling: they are generic words or history. |

## How code is shared

**Choice: one engine, two thin entries.** `git mv` the station into `B/lib/pr-station/`.
`stations/fixers/` and `stations/reviewers/` each hold only `tend.station.ts`, `tend.view.tsx`, the `lib` symlink and the
`example-settings.ts` symlink.

```ts
// B/lib/pr-station/side.ts: the one place "mine or theirs" is decided
export type PrSide = {
  readonly name: "fixers" | "reviewers"
  readonly title: string
  readonly owns: (gh: GitHubFacts, me: string) => boolean
  readonly lanes: readonly Lane[]
  readonly switchName: SwitchName
  readonly actions: readonly string[]
  readonly read: "owns-the-read" | "reads-published"
  readonly lead: { readonly ref: string; readonly name: string; readonly actions: readonly string[] }
}
```

Why, against really dividing the files:

- **Deletion test.** Delete the engine and about 12,000 lines of source reappear in two callers: it earns its place. Delete `PrSide` and "which PRs, which lanes, which actions" spreads back through `store.ts`, `station.ts` and the views. Delete Reviewers' entry and nothing else changes: it is honestly thin.
- **Real seam.** Two adapters cross `PrSide` from the first commit.
- **Cost.** Dividing means untangling `store.ts` (2,094 lines of one closure), `ticks.test.ts` (4,400 lines, 290 tests) and `tend.view.test.tsx` (1,907 lines). Reviewers would be a second store. TS stations have a limited life with the Rust rewrite, so that spend does not pay back.
- **Brian's ruling (D19):** the engine stays in `lib/`. Each station's transfer grows by 138 files and 2.3 MB because every `lib` link carries it; accepted. The style scan is narrowed so the other stations' sheets do not gain the engine's utilities (`station-view-styles.ts` keeps only the `lib` modules the built view imports; the station's own directory and the shared UI root stay scanned whole).
- **Accepted cost.** Reviewers' bundle includes branches it never reaches (ladder, leases, filings), and `isAuthor` stays in the view tables. Harmless: subjects are filtered at the source. Note as a shortcut in `side.ts`: `shortcut: a side's store carries the other side's dead branches, divide if TS outlives the Rust cutover.`

Why `lib/pr-station/` and not a third directory or a symlink between stations:

- Every station already has a `lib` link, and `sync-setup.ts` already mirrors `lib/` into each copy. No new link kind ([[brian-lib-symlinks-rethink]]) and no sync change.
- `lib/` already holds PR code (`pr-leases`, `pr-keeper`, `merge-rules`, `published-prs`, `babysit`).
- **Trap:** `check-station-rules` exempts `lib/`. Moving the engine would silently switch off rule 1 for it. A1 adds `lib/pr-station/` to the checked paths (`tooling/check-station-rules.ts:16`), and the checker's own test proves it.
- **View bundle:** view files keep importing only from `tend/kit` and `import type` from `tend`. `B/source-collection.test.ts` and `views-build.test.ts` are in every A gate.
- **check-deps:** the engine imports only `lib/` and `tend`. Core does not gain an import.

### One GitHub read, one budget

Cut: splitting the query by author (a change to the most-tested read in the repo), and a shared lock-and-cache file (crash handling for no gain).

- `readAllPages` in `store.ts:967` already writes `${statePath}.last-read.json` with every PR's facts. That is the published read.
- Fixers keeps `readOnce`, comment triage, `budgetFloorMs` and `BUDGET_SHARE` exactly as they are. **Reviewers never polls**, so nothing is double-counted.
- The file gains `readAt`, `budget` and `restingUntil` (version 2; `readLastRead` still reads version 1 for the first boot).
- Parents link before filtering, in `withParents`, over all facts. A PR of Brian's stacked on someone else's keeps `isParentNotOwingFix`.
- Reviewers' `source.read` decodes the file only when its bytes changed, then filters by `side.owns`.
- `quicken` on Reviewers (after a post, or the Refresh press) writes `${fixers statePath}.read-wanted` with the time. Fixers' tick calls `core.quicken()` when that time is newer than its last read. About 15 lines.
- GitHub writes: Reviewers takes its own `createRateLimitGate` (`lib/github-budget.ts`) in-process. A shared refusal costs at most one extra refused call per station. Accepted.
- `isCaughtUp`'s `actedAt` rule is unchanged. It waits for a read newer than the station's own act, and `read-wanted` brings that read sooner.

## Where everything goes

Lanes:

| Lane | Station | Note |
|---|---|---|
| fix, revise, self-review, verdict, followups, rebase, requeue, nudge, rerequest | Fixers | Already `isMine`, or Brian's PR by nature |
| **second-pass** (new) | Fixers | Slice C2 |
| review, held-reply | Reviewers | Already `theirs` |
| cleanup | **Both** | Same lane object, over its own subjects |

Actions (`station.ts:536-837`):

| Station | Actions |
|---|---|
| Fixers only | `fix` `verdict` `followups` `refile` `to-workers` `push` `set-draft` `auto-merge` `rebase` `squash` `close` `fixing` `leases` `askLease` `releaseLease` `delegateLease` `setGate` `liftGate` `mergeRules` `ruleMet` `decideLease` `reassignLease` `setReviewerRule` `clearReviewerRule` `babysit` `find` `view` `diff` `checkLogs` and all of `writeActions` |
| Reviewers only | `post` `reviewing` |
| Both | `review` (on Fixers it presses self-review) `discard` `explain` `send` `answer` `choose` `stop` `mute` `unmute` `settleEffect` `refresh` `watch` `unwatch` the lead monitors `watchPrs` `lead` `resetLead` `overview` `inspectPr` `report` `progress` the sub-Worker actions `boardActions` |

`LEAD_ACTIONS` splits the same way into two lists in `side.ts`. The rest of the lead's skill text already takes `station`.

Memory fields, per PR, go with the subject. No field is shared, because a PR belongs to one side: `sessions` `handled` `acted` `landing` `draft` `kept` `question` `bindings` `parked` `failures` `instruction` and the rest stay as they are. Fixers adds nothing to `Memory`; C2's record is a side file.

Report kinds:

| Kind | Filed by | After this build |
|---|---|---|
| `pushed` | The station, filed for the fix session | Refused from a session wearing the ref. A pre-install fixer without the ref still files it |
| `ready` | Only a pre-install fixer without the ref | Refused from the ref. Nothing new uses it; a held fix is now the second pass's `land:false` |
| `committed` (new) | First-line fixer | Slice C1 |
| `escalate` (new) | First-line fixer | Slice C1 |
| `second-pass` (new) | second-pass | Slice C2 |
| `reviewed` | review, self-review | Unchanged |
| `question` `nothing` `failed` `blocked` | fix, etc. | Unchanged |
| `ejection` `followups` | Fixers' lanes | Unchanged |

Page regions (keep the design system; no new visuals):

- **Fixers:** Fixing switch, reviewer-rule card, lead slot, plates `needsYou` `ready` `working` `queued` `stuck` `yours` `yourDrafts` `landed` `later`.
- **Reviewers:** Reviewing switch, lead slot, plates `needsYou` `working` `queued` `stuck` `landed` `later`. A plate with no rows is already not drawn, so the plate list does not change.
- **The only thing crossing the page today** is a stack tree whose parent is on the other side. `pageOf` already cuts a row with no parent on the page (`page.ts:48`), so it needs no code; a test pins it.
- **New row** in `SITUATIONS` (C2): `Second pass` (working, press `stop`), placed above `Fix ready`. `Fix ready` itself is unchanged and now shows the second pass's hold. New plates: none. New presses: none.

## The fix flow

Every decision, as the flows checklist asks:

| Decision | Who | Owner and state |
|---|---|---|
| How to fix it, and what to commit | Judgment: first-line fixer | Its clone |
| Is this past a first-line fix? (file `escalate`) | Judgment: first-line fixer | Report |
| Is the work good, or must I take over? | Judgment: second pass | Its session |
| Land or hold, and why | Judgment: second pass | `second-pass` report |
| Does it change scope or design? | Judgment: second pass, via `question` or `to-workers` | Existing paths |
| Which session is the fixer | Rule | `memory.sessions.fix` |
| Who may push | Rule | The `commits-only` ref, read by Safety |
| Which model a new fixer starts on | Rule | `settings.firstLine` |
| Start the second pass in the clone | Rule | `second-pass` obligation |
| ADR always holds | Rule | `second-pass` settle |
| Who pushes | Rule | Station, `pushPrepared` |
| Is the commit stale? | Rule | `prepared.held !== gh.head` |

State machine (`prepared` is the existing record `{held, local, sessionId}`):

```
fix lane owed
  │ first pass: settings.firstLine, or a moved Worker's own model; wearing `commits-only` either way
  ▼
FIXING ──nothing────────────────► credited, as today (no commit, no second pass)
  │   ──question/failed/blocked─► as today
  │   ──committed{head,summary}─┐
  │   ──escalate{tried,why}─────┤ handoff recorded; assignment retained (phase "second-pass")
  ▼                             ▼
SECOND PASS: one fresh Opus session, same clone, owes `second-pass:<fix assignment id>`
  │ reads; takes over and commits itself if it isn't good
  ├─ filed, land:true, not ADR ─► station checks clone, pushes, files `pushed`, posts replies ─► credited
  ├─ filed, land:false, or ADR ─► held at "Fix ready"; Push press pushes exactly that commit
  ├─ nothing ───────────────────► fix credited, nothing pushed
  ├─ question / to-workers ─────► existing paths
  └─ dies or gives up ──────────► existing give-up row and station trouble to the lead

Head moved (prepared.held ≠ gh.head) before the push
  └─ the same second-pass session is told to put its work on the new head and file again
```

How the awkward cases resolve:

- **One report, both cases.** `second-pass` is `{head, summary, land, why, heldFor, replies}`. `head` is whatever HEAD it leaves: DeepSeek's commit if good, its own if it took over. The station can't tell which and doesn't need to. `prepared` is set from it.
- **Fresh means fresh.** The first start uses `fresh()` with no remembered session. One second pass per fix assignment; a later fix round gets its own.
- **The next fix round goes back to DeepSeek.** `SIDE_OF_LANE["second-pass"] = null`, so `wokenOnItsSide` never wakes the Opus session for fix work. A test pins it.
- **The push, one path.** `pushedByStation`, extended to run without a press and to use `prepared.sessionId`'s checkout. It files `pushed` as `memory.sessions.fix`, so the fix assignment is credited as today. It runs through the station's own command runner (`io.ts:400`), which is no agent door, so Safety never judges it.
- **Second-pass session dies or gives up.** It is a lane failure at the head, retried on the lane's limit and then `hasLaneGivenUp`. The `onStuck` path mails the lead as station trouble, and the row reads `Gave up on the fix`. `second-pass` stays out of `READS_ONLY`, because this is the PR's own work. The commit stays in the clone. The Fix press, while a second pass is owed, presses `second-pass` and starts a new session (as Review presses self-review on a PR of Brian's), so no new DeepSeek round overwrites anything.
- **Restart mid-pass.** The lane store already recovers a running worker.
- **Crash between push and credit.** Rule run each tick: if `prepared.local === gh.head`, file `pushed` and clear `prepared`. Idempotent, and modelled on `reconcileSelfReviews` (`store.ts:2037`).
- **Clone not as filed.** `pushPrepared` already refuses a dirty clone or a moved HEAD (`push.ts:10-11`). The station treats that like a stale head: it tells the session once, and sets `actionError` on the row.
- **`--force-with-lease`** to `prepared.held` already refuses a branch that moved. Same stale path. `Push it.` is gone from the fallback: nobody but the station pushes.
- **Self-review.** `hasNoHeldFix` and `hasNoFixInFlight` keep it waiting: `committed` and `escalate` write a `landing {by:"fix", land:false}` at the head, the same shape as a hold today. The new row sits above `Fix ready`, so the page says "second pass" rather than offering Push.
- **Bot-round limit (P).** `BOT_ONLY_ROUND` counts completed assignments, and a second pass is inside its fix assignment, so one fix counts once. A test pins this.
- **ADR.** `isNotAdr` is unchanged for reviews. `land` is ignored on an ADR, so it holds at `Fix ready`, and only Brian's own Push pushes it, via `approveAdrPush` then `pushedByStation`. `approveAdrPush` records `memory.sessions.fix`, so the existing approval match holds. A lead's press stays refused (lead rule D4).
- **Fix thread replies.** A `fixed` reply must not name a commit that may never land. `reply` refuses outcome `fixed` from the ref. The second pass files replies in its report, and the station posts them after the push. `no-change` and `asked` go at once.
- **`guided`** stays as it is. Its session wears the ref and files `committed`, so a second pass follows. A second pass may not arm `guided`: `reportRefusalOf` already refuses a press a lane doesn't own.
- **`to-workers`** leaves the first-line brief (`escalate` replaces it) and goes in the second pass's.

### How DeepSeek is stopped from pushing

**Safety knows, and that is the whole mechanism** (Brian's ruling). No lease, credential or clone tricks.

How Safety can learn a rule today, and why this one fits the third:

| Way in | Fits? |
|---|---|
| Saved decisions (`c90dc5f9a`, `decisions.ts`) | No. They are Brian's dated words, read by the reviewer model and they expire. This is a standing rule, and "if code can decide it, code decides it". |
| Rules file (`~/.pi/agent/permissions.json`, project `.pi/permissions.json`) | No. It matches the command and the clone. Both fixers run the same command in the same clone. |
| A check in code over the caller, ahead of the model | **Yes.** `checked()` already does this for leases and reviewer requests. `isDecisionLead` (`decisions.ts:33`) is the same shape: it reads `caller.refs`. |

`61ef2ee07` (code Tendies) is the Rust gate, so it doesn't apply to this TS build.

**How Safety knows a session is in the fix lane: a ref.** The daemon already hands every gated call `caller.refs` (`packages/tend/src/permissions.ts:30`), so Safety needs no new fact from core, and neither model name nor lane.

- Every session in the fix lane's first pass wears `{kind: "commits-only", id: "<pr>"}`, added beside the PR's refs where `startWorker` is called. It depends on the lane, not the model, so `firstLine: null` makes no difference.
- The second-pass Opus session wears it too (D18), so nothing in the fix lane can push, and Safety needs no way to tell the two passes apart.
- A session leaves the rule when it leaves the lane: `to-workers` takes the ref off as the session moves (through the verb `lib/projects/stamp.ts` uses), so a Worker can push again.
- A Worker moved to PRs wears it from the move (D17), through the verb `lib/projects/stamp.ts` uses.
- A DeepSeek session that a usage limit moves onto an Opus rung keeps the ref and still can't push. That's correct: the flow for that session is still commit, then second pass.

The whole change in Safety, in `stations/safety/station.ts` `checked()`, right after `const pushes = pushTargets(call)`:

```ts
if (isUnderCommitsOnly(call) && (pushes.targets.length > 0 || pushes.unreadable !== null)) return { allow: false, reason: COMMITS_ONLY_REFUSAL }
```

- `COMMITS_ONLY_REF` and `isCommitsOnly` live in `lib/commits-only.ts`, three lines imported by both Safety and the engine.
- `COMMITS_ONLY_REFUSAL` reads: "The station pushes this after a second pass: commit and file `committed`."
- `pushTargets` already covers `git push` in every readable and unreadable shape, plus MCP ref writes. `shortcut: `gh api` writes to git refs aren't in this check, and go to the rules and reviewer like any other call; add them if one is ever seen.`
- Station pushes aren't gated calls (`io.ts:400` runs them through the station's own runner; Safety only judges agent doors), so the one push route is never refused.

**A sub-Worker's push follows the chain.** Safety can already read the delegation chain: `gated(tend, sessions)` gives each session's `parentId`, and `brian-said.ts:143` keeps it. It can't read an ancestor's refs, because `GatedSession` carries none. So Safety remembers each session it sees wearing the ref (the `delegate` call is itself a gated call, so the parent is seen before the child exists), and it refuses a push whose caller has a remembered ancestor. `brianSaid` gains `ancestorsOf(sessionId)`.

`shortcut: the remembered set is in memory, so after a daemon restart a sub-Worker's push passes until its DeepSeek parent next makes a gated call; persist it if that ever matters.`

Refs are the station's to write: `procedures.ts:955` keeps `sessions.identity` from agents. C3 proves an agent can't drop its own ref.

## Seat: the generic mechanism for leads

**Core never hears the word "lead".** Tend core learns: a station may declare named seats; a session spawned into a seat runs under that seat's fence and ladder.

```ts
// packages/tend/src/station-config.ts
export type StationAgentsFence = {
  readonly programs: readonly string[]
  readonly credentials?: Readonly<Record<string, readonly RouteCredentialKind[]>>
  readonly providers?: { readonly deny?: readonly string[] }
  readonly seats?: Readonly<Record<string, StationSeat>>
}
export type StationSeat = { readonly fence: Omit<StationAgentsFence, "seats">; readonly ladder: string }
```

- Spawn: `conversation: { seat: "lead", … }`. Only a station's own handle may name one: an agent's `sessions.spawn` naming a seat is refused, and an unknown seat is refused by name.
- The seat is written on the run (`ConversationRunRecord.seat`, decoded like `pinned`). It survives revive, fork and program switch, and it cannot be changed. `sessions.move` drops it.
- Resolution has one seam. `fenceOf(stationId)` becomes `fenceOf({stationId, seat})`, and a seat's ladder feeds `homeLadderOf`'s `station` input. A pin still wins, inside the seat's fence.
- A ladder name the policy does not hold refuses the spawn in words: there is no fallback and no default ([[brian-avoid-optionality-and-defaults]]). `withLadderCrossings` reports a crossing for each seat too.
- Sites to change (20): `agent-policy.ts` 75, 105, 114, 124, 135, 136, 147, 148, 158, 175; `conversation-host.ts` 1037, 1044, 2943, 4168, 4834, 5085; `session-host.ts` 1998, 2008; `station-hosting.ts` 1076, 1449; `ladder-crossings.ts` 18-19; `agent-settings.ts` 262, 269; `station-admission.ts` 401-406; `daemon-sidecar.ts:532`.

Values live in setup, not core:

```ts
// B/lib/pr-station/side.ts, reading B/lib/workflow-settings.ts: leadLadder: string  (required)
agents: { programs: ["pi"], credentials: { pi: ["home", "tag"] },
  seats: { lead: { fence: { programs: ["claude-code", "pi"], credentials: { "claude-code": ["home", "own"], pi: ["home", "tag"] } }, ladder: settings.leadLadder } } }
```

`example-settings.ts` and the ai-sharing setting say `leadLadder: "workers"`, the Workers ladder (Claude work → Claude own → litellm).

**The automation guarantee.** Fixers and reviewers carry no seat, so they stay on `{programs:["pi"]}` and the `fixers`/`reviewers` ladder. The test in B2 proves it in one station with both kinds of session.

## Model config

| Who | Runs on | Where the value lives |
|---|---|---|
| New fixer | DeepSeek at top effort | New required `WorkflowSettings.firstLine: { model: string; thinkingLevel: string } \| null` |
| Second pass, self-review, reviewer | Opus | No launch override: they inherit the first rung of the station's ladder (`tend-prs`, litellm Opus), as self-review and review do today |
| Lead | Claude Code ladder | `leadLadder` |

- `firstLine` values in `example-settings.ts` and the ai-sharing setting: `{ model: "litellm/fireworks/global/deepseek-v4-1-flash", thinkingLevel: "xhigh" }`.
- `null` means "no cheaper first line": new fixers run on the ladder, with the same flow (D13). The key is required, so a setup that hasn't chosen fails its typecheck rather than getting a hidden default.
- `settings.selfReview`'s optional env override is left alone. Not this build's concern.
- A fallback is safe: `decide` compares accounts, so a DeepSeek session on `tend-prs` stays on its model until a limit moves it. The ref stays on the session, so a first-line fixer that fell back to Opus still can't push.

Ladders in `agent-policy.json`, in both `B/` and ai-sharing: the `prs` ladder keeps its name and rungs, and its `stations` becomes `["fixers", "reviewers"]`. Leads use the `workers` ladder through the seat, so that ladder's `stations` list does not change.

## Reviewers' model seam

`lib/pr-station/review-model.ts`, used by `onGitHub.launch`:

```ts
export const reviewLaunchOf = (_pr: PullRequest): { model?: string; thinkingLevel?: string } => ({})
```

Today's reviewer model is "whatever the ladder says", which is `{}`. `ReviewRoute.launch` widens from `(settings)` to `(pr, settings)`. No metric, no setting. `shortcut: one answer for every PR, until Brian decides how complexity is measured.`

## Migration

No core code: "prs" must not enter the daemon, so `station-layout-migration.ts` is the model for the discipline (once, resumable, refuses conflicts, marker on finish) but not the place. It runs from station code.

### State files

Each station's first `load()`, before `core.load()`, runs `splitFromPrs(side, files)` in `lib/pr-station/split-migration.ts`:

- Reads from `stateRoot(env,"prs")`; writes to its own root. **Copies, never moves**, so rollback is untouched.
- Each file is written with `saveDurableFile` (atomic), then a marker `split-from-prs-v1.json` when all are done. Rerun after a crash is safe: it recomputes the same bytes and overwrites.
- A target already there with different bytes and no marker refuses by name and stops that station, as `StationLayoutConflictError` does. No old state dir: nothing to do, marker written.
- **Who owns a PR:** author from `prs.json.last-read.json`; else lanes in its memory (`review` or `held-reply` → reviewers); else fixers.

| File (`prs.json…`) | Fixers | Reviewers |
|---|---|---|
| `prs.json`: `memories` | Brian's PRs | Others' |
| `prs.json`: `switches` | `fixing` | `reviewing` |
| `prs.json`: `engine.assignments/receipts` | routes not `:review`/`:held-reply` | routes `:review`, `:held-reply`, and `:cleanup` of its PRs |
| `prs.reports.json` (mailbox) | Reports by sessions it owns | Same; an unknown session goes to Fixers with a warning |
| `.last-read.json` | Copied whole (it owns the read) | none |
| `.run-comments.json` | `fix` runs | `review` runs |
| `.stacks` `.comment-triage` `.prepared-pushes` `.guided` `.handbacks` `.to-workers` `.handoffs` `.ladder` `.push-approvals` `.bot-rounds` `.flake-filings` `.dropped-` `.workflow-scope` `.reviewer-rule` `.reviewer-asks` | Copied whole | none |
| Landing ledger records | `station:"prs"`, lane not `review` → `fixers` | lane `review` → `reviewers` |
| Roster, `pending-programs`, cleanup queue, monitors | Entries by owning PR's side | Same |
| `lead-talk-back.json`, lead watches | Dropped with the old lead (D8) | none |
| `prs.rows.json` | Republished on first tick | Same |
| `leases/book.json` (shared root) | Holder `{kind:"station",id:"prs"}` → `"fixers"`, written once. Safety matches holder id to caller station, so this must land with the move | none |

Old state dir: deleted by hand after a week, same as the rename's backup. Listed in E3.

### Live sessions and daemon records

The daemon holds sessions under `stations[prs]`. Moving them needs a running station that owns them, so:

- **`stations/prs/` stays for one release as a retiring station** (under 100 lines, E2). No lanes and no GitHub. Its loop, for each of its sessions:
  - **Lead (`prs-lead`):** archive (D8).
  - **Lock keeper (`prs-lock-keeper`):** retire; Fixers respawns on need.
  - **Others:** once resting, `tend.sessions.move(id, side)`, where side comes from the copied state. Idempotent because a moved session has left the list. A session Fixers/Reviewers doesn't know goes to Fixers.
- It keeps one action alive for a turn in flight: `report` and `progress` write straight into the target station's mailbox file by the same `splitFromPrs` owner rule. Everything else answers: "This station is now `fixers` and `reviewers`: use `actions.fixers.<verb>`."
- Its page says only how many sessions remain. A later mirror deletes the directory when its session list is empty, checked by hand in E3.
- **Refs:** Workers' `load` rewrites its own sessions' PR refs with `target.station: "prs"` to the PR's side, with the verb `lib/projects/stamp.ts` uses (`RefsChange`). Once, guarded by its own marker.
- **Tabs and desks** saved as `prs` or `d:prs/<n>` show as gone. Brian reopens them: named in the install note, no code.
- **Station record `prs`** in daemon state goes away by itself when the retiring station is removed; pins and change logs under that id stay as inert history.

### ai-sharing

Order matters; `sync-setup` does not delete a station directory it no longer sees.

1. In tend: `bun run examples/stations/brian/scripts/sync-setup.ts` (dry `--check` first). `cmp` lib copies first ([[ai-sharing-lib-copies-diverge]]).
2. `contexts/prs/` is replaced with the retiring station by hand; add `contexts/fixers`, `contexts/reviewers`.
3. Setting file: `firstLine`, `leadLadder`. `agent-policy.json`: ladder `stations`.
4. Skills, each with `actions.prs` → the right station: `pr-fix-agent/SKILL.md` (3 sites, plus: a first-line brief's commit-and-report beats the skill's push steps), `tend-prs/SKILL.md` (23), `review-pr/tend-mode.md` (12), `open-pr/SKILL.md` (2), `authored-pr-fix/`, `babysit-prs/`, `ai-pr-review/`, `adr-pr-review/`, `agent-browser-smoke-test/`, `explain-diff-html/`, `skill-inventory/`, `video-demo/`, and `pi/agent/AGENTS.md` (1).
5. `scripts/prs-local-daemon.sh`, `scripts/prs-typecheck.sh`: paths.
6. Apply policy over RPC as usual; `host.reload` every station. This needs Brian: he runs installs.

## Counted sites

Raw count at base, by this command (run from the root; it excludes the station itself and history):

```sh
rg -n '"prs"|prsPath|actions\.prs|prs-lead|prs\.json|stationId\("prs"\)|station: "prs"|stations/prs|PRS_|/prs/' \
  -g '!examples/stations/brian/stations/prs/**' -g '!backlog/**' -g '!dioxus/**' -g '!poc/**' -g '!work/**' -g '!tmp/**' \
  -g '!node_modules/**' -g '!examples/stations/pr-babysitters/**' -g '!examples/stations/pr-reviewers/**' -g '!docs/adr/**' -g '!*.md' . | wc -l
```

**1158 total:**
- **582 in core tests** (`apps/`, `packages/`, `native/`): `"prs"` is just a fixture station name there. Left alone; they prove nothing about this station. Grep once in A4 for any that import from `stations/prs`.
- **444 in tests** under `B/`, `tooling/`, `tests/` (table below).
- **132 non-test sites** (table below; historic and generic ones marked keep).

Inside the station: 112 `actions.prs`, 262 `"prs"`/`PRS_`/`prs.json`/`prs-lead`/`prs-lock`. Those are handled by parametrising on `side.name` in A2 and A4; done-check is the same `rg` on `lib/pr-station/`, allowed only in `split-migration.ts`, `side.ts` history comments (none), and `PRS_` env names.

| Non-test site | Slice |
|---|---|
| `tooling/check-station-rules.ts:16` | A1 |
| `tooling/verification/rules-engine-lab.ts:44,347`; `rules-engine-lab/materialize.ts:6,18` | A1, A4 |
| `tooling/visual/src/visual-fixtures.ts:41-45`; `design-adoption-fixture.tsx:6-7` (imports) | A1 |
| `tooling/visual/src/visual.tsx:189-293`; `visual-fixtures.ts:675-2652` (station ids) | A5 |
| `examples/tsconfig.json:14`; `packages/renderer/tsconfig.json:49`; `B/scripts/install-runtime-types.ts:10` | A1 leaves `rootDirs` alone (both type checks pass either way, and `stations/workers/prs` no longer exists); A4 deletes `rootDirs` from both tsconfigs and from `install-runtime-types.ts:10` |
| `B/lib/workflow-profile.ts:49` (union) | A4 |
| `B/lib/profile-workers.ts:108,170,178` (`sibling`, `actionStationIds`, lease release) | A4 |
| `B/lib/worker-capabilities.ts:51`, `lib/worker-delegation.ts:159` (defaults → required) | A4 |
| `B/lib/babysit.ts:273` | A4 |
| `B/lib/pr-gates.ts:5`, `pr-keeper.ts:46`, `merge-rules.ts:91`, `pr-leases.ts:77,161,173,339`, `lead-monitors.ts:23`, `reviewer-requests.ts:24,74` (words) | A4 |
| `B/lib/published-prs.ts:19,48` | A4 |
| `B/lib/prs-settings.ts:18` (state path by side) | A2 |
| `B/lib/prs-settings.ts` others, `lib/item-shapes.ts`, `lib/worker-monitors.ts:300`, `workers/monitors/monitor-runner.ts:177` | keep (env names, or "prs" meaning pull requests) |
| `B/stations/workers/station.ts:257,271,273,350,400,416,451,809,814,817,849,891,981` | A4 (`:400,:416,:451` read both rosters) |
| `B/stations/workers/arrival-guidance.ts:4` | A4 |
| `B/stations/safety/station.ts:137-141`, `safety/decisions.ts:9,12` | A4 |
| `B/stations/retrospective/station.ts:43`; `testing/ledger.ts:14-17` | A4 |
| `B/stations/backlog/station.ts:234`, `io.ts:132` (read both files) `verbs.tsx:142` (row's station) | A4 |
| `B/agent-policy.json:241,278` | E3 |
| `tooling/maintenance/*`, `docs/redesign/*`, `docs/research/*`, `packages/kit/src/panes.tsx:14` | keep (D12) |
| Docs: `docs/agents/station-rules.md` (17), `B/README.md`, `B/docs/glossary.md`, `B/docs/worker-monitors.md`, `stations/retrospective/README.md`, `stations/safety/README.md` | A4; `lib/pr-station/README.md` moved with A1, updated A4, C2 |

| Tests under `B/`, `tooling/`, `tests/` (count) | Slice |
|---|---|
| `lib/github-requests` 55, `lib/babysit` 44, `lib/worker-capabilities` 32, `lib/ledger` 15, `lib/pr-leases` 14, `lib/switch-program` 13, `lib/session-monitors` 11, `lib/clone-transfer` 7, `lib/revise-requests` 5, `lib/published-prs` 5, `lib/pr-gates` 5, `lib/projects/index` 4, `lib/lanes/memory` 4, `lib/published-items` 3, and 12 lib files at 1-2 each | A4 |
| `stations/upkeep/tend.station` 30, `setup-check` 12, `tend.view` 4, `landing` 2 (a fixture name: leave unless a test reads the real station) | Check in A4 |
| `stations/workers/tend.station` 26, `database` 8, `monitor-runner` 6, `workflow-actions` 3, `arrival-guidance` 3 | A4 |
| `stations/safety/tend.station` 10, `brian-said` 8, `decisions` 7, `brief` 5, `outage` 3, `tend.view` 1 | A4 |
| `stations/backlog/tend.station` 4, `tend.view` 3, `project-status` 3, `due-dates` 1 | A4 |
| `B/agent-policy` 14, `ui-actions-agent-callable` 6, `stations/leads` 3, `source-collection` 1, `board-authoring-reach` 1 | A4 |
| `B/scripts/sync-setup` 3 | keep (generic fixture) |
| `tooling/station-rules/prs-soundness` 5, `prs-trace` 4, `authoring-recipe` 2, `prs-imports` 1; `tooling/check-station-rules` 1; `tooling/test-shards` 1; `tooling/release/local-channel` 2 | A1 |
| `tests/acceptance/rules-engine-lab` 6, `-lifecycle` 1; `rules-engine-lab/pr-checks-source` 1 | A1, A4 |
| `tooling/visual` `visual-fixtures` 4, `prs-fixtures` 2 | A5 |
| `tooling/maintenance/*` 17 | keep |

## Gates

Prefix every command with this. Plain `bun` on this Mac is 1.3.2 and `CLAUDECODE` quiets the reporter ([[tend-bun-132-shadows-142]], [[bun-test-quiet-under-claudecode]]):

```sh
env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH"
```

| Name | Command | Baseline at base (run 2026-11-03) |
|---|---|---|
| `g-prs` | `bun test examples/stations/brian/stations/prs` (follows the `lib` link) | 2687 pass, 0 fail, 179 files |
| `g-lib` | `bun test examples/stations/brian/lib` | 1275 pass, 0 fail, 111 files |
| `g-others` | `bun test examples/stations/brian/stations/backlog examples/stations/brian/stations/workers examples/stations/brian/stations/upkeep examples/stations/brian/stations/safety examples/stations/brian/stations/retrospective examples/stations/brian/stations/pantry examples/stations/brian/stations/leads.test.ts` | 3112 pass, 4 skip, 0 fail |
| `g-root` | `bun test examples/stations/brian/agent-policy.test.ts examples/stations/brian/ui-actions-agent-callable.test.ts examples/stations/brian/views-build.test.ts examples/stations/brian/controllers-build.test.ts examples/stations/brian/source-collection.test.ts examples/stations/brian/carry-declaration.test.ts examples/stations/brian/workflow-profile-catalog.test.ts` | 94 pass, 0 fail |
| `g-tooling` | `bun test tooling/station-rules tooling/check-station-rules.test.ts tooling/station-vocabulary.test.ts` | 127 pass, 0 fail |
| `g-agents` | `bun test apps/daemon/src/conversations/agent-policy.test.ts apps/daemon/src/conversations/agent-routing.test.ts apps/daemon/src/conversations/ladder-crossings.test.ts` | 72 pass, 0 fail |
| `g-rules` | `bun run check-station-rules` | clean |
| `g-deps` | `bun run check-deps` | clean |
| `g-types` | `bun run check-types:core && bun run check-types:examples` | 0 errors each |
| `g-seat` | `bun test apps/daemon/src/conversations apps/daemon/src/sessions/session-host.test.ts packages/tend/src` | 2021 pass, 1 fail, 64 files (flake, below) |
| `g-wide` | `bun run test:examples` | 4922 pass, 5 skip, 0 fail, 308 files |
| `g-visual` | `bun test tooling/visual/src/prs-fixtures.test.tsx tooling/visual/src/visual-fixtures.test.ts tests/acceptance/rules-engine-lab.test.ts` | 35 pass, 0 fail alone (flake, below) |

**Pre-existing failures: two, both load flakes, neither reproduced alone.**
- `apps/daemon/src/conversations/provider-setup.test.ts`, "claude-code spawned, prompted and switched to codex, then rested and swept at boot… (C3)": failed once in `g-seat` at 5011 ms with `"describe" refused: The agent program is stopping.` Alone: 5 pass, 0 fail.
- `g-visual`: one unnamed failure (34 pass, 1 fail) when run straight after `g-wide`. Alone: 35 pass. I did not capture its name.

They ran while another agent was deleting `pr-babysitters` in this worktree and with other lanes just finished, so load or that deletion may explain them. A slice that meets either reruns it alone once, and fixes it if it fails again. Failing tests are ours, so do not wave them through.

`test:ui` and `check-types:ui` were not run for this baseline; A5 runs them first, before its change. Counts overlap: `g-prs` includes `lib` through the link. After A1, `g-prs` and `g-lib` are one run (2709 pass, 181 files) because `stations/prs` holds only the entries and the link, and `g-others` is 4573 pass, 4 skip because each `lib` link pulls in the engine's tests. Once the engine is in `lib/`, `g-prs` is replaced by `g-fixers` and `g-reviewers` (`stations/fixers`, `stations/reviewers`), each of which picks up `lib/` through its own link.

**Never a real model or key in a test** ([[brian-tests-on-claude-sub-only]]). Clock, random, files and git go through the seams already on `PrsSeams`/`Io` ([[inject-io-interfaces]]).

## Slices

Each rating is a 1-3 difficulty.

**Seats for this build** (they override the model table in `build-in-slices`):

| Seat | Who | How |
|---|---|---|
| Spec, slice review | Opus 5.5, medium | Agent tool: `subagent_type: "reviewer"`, `model: "opus"`, `effort: "medium"` |
| Build a slice, by default | Sonnet 5.5, medium | Agent tool: `subagent_type: "builder"`, `model: "sonnet"`, `effort: "medium"` |
| Build B2 and C2 | Opus 5.5, medium | Same, with `model: "opus"` |

Opus builds only these two, because tests can't fully cover what a miss costs there:

- **B2:** 20 sites across 5,000-line files. One missed lookup silently lets an automated session onto Claude Code, which is ruling 6, and the guarantee test only covers the paths it names.
- **C2:** it retains assignments and settles effects inside the 2,094-line store closure, including crash paths. The plan can't name every interaction with the ledger.

A3, E1 and E3 are also rated high but go to Sonnet: A3 and E1 are pinned by tests that fully state the behaviour, and E3 is a runbook Brian runs.

Build one slice per agent, in this worktree and not an isolated copy, and never two at once that touch the same files. The builder has no conversation, so each brief is this text, filled in:

```text
You build one slice of backlog/pr-stations/plan.md. Read that file's sections named below first, then do only this slice.
Worktree: /Users/brianmeier/dev/tend/.claude/worktrees/fixers-reviewers (branch feat/fixers-reviewers-split). Work only there. cd there first.
Slice: <id>. Start head: <sha>. Sections to read: <slice>, Decisions taken, <section it builds on>.
Gates: <names from Gates, with the env prefix>. Expected counts after: <numbers>. Also run `bun run test:examples`.
Do not touch: <files other slices own>. Never ~/.config/tend/. No push, install, or real model or key in a test.
Every choice is made in the plan. If the plan is wrong or silent, stop and report it; do not decide.
Prove each new test fails: break the line it guards, paste the failing name, restore.
Follow build-in-slices' pre-hand-in checklist. No explanatory comments, nested ternaries or `continue`.
Commit with Conventional Commits, ending with the attribution line you were given.
Report: changed paths, gate counts, red proofs, and each new exported symbol with its caller count.
```

The reviewer gets the slice's text and diff, never the builder's conclusion, and sends fixes back to the same builder through SendMessage.

Dependencies: P → A1 → A2 → A3 → A4 → A5. **B1 → B2 are independent of A** (different files) and can run alongside. B3 needs A4 + B2. C1–C5 need A4, in order except C5 (independent of C1-C4 once A4 is in). D needs A2 only and is independent of B and C. E1–E4 come last. The tree is green after each, but **nothing installs before E**.

### P. Bring in what is live but not on this base (rating 1)

ai-sharing is ahead of this branch. These commits are on `slice/gardens-boot` and already mirrored, so a split without them would remove live behaviour:

| Commit | What |
|---|---|
| `468bf97f7` | A fixer stops after 3 bot-only rounds |
| `706cbbd0f` | Safety: words Brian typed in a lead's chat are confirmed by matching. C3 edits the same `station.ts` and `brian-said.ts` |
| `ede9adf13` | A station's page on a lead creates its board and logs a failure once |

- `git cherry-pick` them in that order. Never merge that branch.
- If one has landed on main meanwhile, rebase onto main and drop it from the list.
- Tests come with them. Gates: `g-prs`, `g-lib`, `g-others`, each up by those commits' tests. Record the new counts in the slice report; later slices use them.

**Done-check**, run and pasted into the slice report:

```sh
A=~/dev/ai-sharing/brian-setup/tend; B=examples/stations/brian
diff -rq -x lib -x node_modules $B/stations/prs $A/contexts/prs
diff -rq -x node_modules $B/lib $A/lib
```

Only known setup differences may show: sanitized names and example settings. List everything else, and stop for a decision if a difference is behaviour. Before P, on the base, `lib` shows 9 lines, among them `backoff.ts`, `lead-page`, `batch-page`, `rested-work`, `session-retirement`, `prs-settings`. `contexts/prs` shows many, mostly from sanitized names.

### A1. Move the engine, no behaviour change (rating 1)

Files: `git mv` everything in `B/stations/prs/` except `tend.station.ts`, `tend.view.tsx`, `lib`, `example-settings.ts` to `B/lib/pr-station/`.

1. In moved files: `from "./lib/` → `from "../`; `from "./example-settings"` → `from "../../example-settings"`. In `testing/`: `../lib/` → `../../`. Use `sed`, then read the diff.
2. In `B/stations/prs/tend.station.ts` and `tend.view.tsx`: `./station`, `./region` → `./lib/pr-station/station`, `./lib/pr-station/region`.
3. Update the "A1" rows of the site tables, including tsconfig `rootDirs`.
4. `tooling/check-station-rules.ts`: station code = outside `lib/`, **or** under `lib/pr-station/`. `isPrsComponent` → path includes `/lib/pr-station/`.

Reuse: nothing new. Test: add to `tooling/check-station-rules.test.ts` a case with `.holds(` in `B/lib/pr-station/x.ts`, expected refused.
Gate: `g-prs` equal 2687 plus P's; `g-lib`, `g-root`, `g-tooling`, `g-rules`, `g-deps`, `g-types`. `source-collection` must pass.

### A2. `PrSide`, still one station (rating 2)

1. Add `B/lib/pr-station/side.ts` as above, plus `FIXERS`, `REVIEWERS`, and in `testing/` an `UNSPLIT` adapter: owns everything, every lane. Existing suites use it through `testing/tend.ts`. Suites are not divided; that is a cut, see Leanness.
2. `createPrsStation(profile, settings, seams)` gains a required `side`. `lanes` becomes `side.lanes` in `makeStore`. `publishRows`, `mailbox`, `createProfileWorkers({namespace})`, `activationScopeOf`, log prefixes and `stationId` take `side.name`. `PRS_SETTLE.station` and `reportCallOf` take the name.
3. `makeStore` filters by `side.owns` after `withParents` (the facts passed to `core`), so subjects are only its own.
4. `settingsOf` takes `side` for `statePath`.
5. The `actions` table goes through `pick(side.actions)`; a name in `side.actions` not in the table throws at build.
6. `stations/prs/tend.station.ts` passes a side named `prs` that is `UNSPLIT`. Temporary; A4 deletes it.

Reuse: `isAuthor` (`rules.ts`), `withParents`. New tests in `lib/pr-station/side.test.ts`: a `REVIEWERS` store over two PRs lists only the other author's and never starts a fix; a `FIXERS` store never starts a review; `cleanup` retires in both; action names are the table above.
Gate: all A1 gates, plus new tests.

### A3. Reviewers reads the published read (rating 3)

1. `readAllPages`: write `{version:2, readAt, budget, restingUntil, facts}`. `readLastRead` accepts version 1 (`readAt: 0`, others null). Readers of the file: only `load`.
2. `side.read === "reads-published"`: `source` loads the file through the same decoder, only when bytes changed, and skips `readOnce`, triage and stack-file writes. `budget`/`restingUntil` come from the file; `pace.floorMs` for this side is 0 and its read is a local file read.
3. `read-wanted`: `quicken` on the reading side writes the time; Fixers' tick compares it to `refreshedAt` and calls `core.quicken()`.
4. Path: `${fixersStatePath}.last-read.json`, from `settingsOf(env, ..., FIXERS)`.

Tests in `lib/pr-station/shared-read.test.ts` via injected `io.file` and a fake `github`: Reviewers makes zero GraphQL calls over many ticks; a Fixers read reaches Reviewers' rows; a Reviewers post then its `isCaughtUp` wait clears only on a newer read; Fixers stopped means Reviewers' draw shows read age and starts nothing new; refused budget shows on both; a version-1 file reads.
Gate: A2's, plus `budget.test.ts`, `pagination.test.ts`, `sync-behavior.test.ts` unchanged.

### A4. Two stations, full rename (rating 2, long)

1. `git mv B/stations/prs B/stations/fixers`; add `B/stations/reviewers/` with the same four entries (symlinks included). Each `tend.station.ts` passes its side. Controllers/views tests pick them up by directory: expected station ids `fixers`, `reviewers`.
2. `workflow-profile.ts` union; `WorkerActionStationIds.prs` → `.fixers`, and `reviewers` gets `TASK_ACTIONS` `["report","progress","explain"]`. Make the defaults at `worker-capabilities.ts:51` and `worker-delegation.ts:159` required parameters ([[brian-avoid-optionality-and-defaults]]).
3. `profile-workers.ts:108`: `sibling` fixers↔workers; reviewers → workers. `keepsOwnSubWorkers` (`worker-capabilities.ts:55`) true on both.
4. All "A4" rows above. Published rows: Backlog reads `fixers` and `reviewers` and concatenates; `openDesk` uses `published.station`. The `PublishedPrs` shape does not change.
5. `leads.test.ts`, `ui-actions-agent-callable.test.ts`: two entries where one was.
6. `reassignLease` `to: "prs"` → `to: "fixers"`.
7. Briefs and `reportCallOf`: `actions.${station}.…`. The fix and review briefs differ in which station's name appears, and reads always say `actions.fixers`.

Reuse: `prs`'s `withProjectPeers`, `createForeignRoster`. Test: `B/stations/split.test.ts`, from both ends: a Worker `to-prs` lands in Fixers; a Worker's `actions.fixers.babysit` is accepted; Backlog's project status shows rows from both stations and each opens the right desk; Safety refuses a reviewer request by shell from either station.
Done-check: the counting command gives only "keep" rows and core fixtures. Gates: `g-fixers`, `g-reviewers`, `g-lib`, `g-others`, `g-root`, `g-tooling`, `g-rules`, `g-deps`, `g-types`.

### A5. The two pages (rating 1)

`region.tsx`, `regions.tsx`, `tend.view.tsx`, `desk.tsx`: show one switch from `side.switchName` and the reviewer-rule card only on Fixers. `PrsDraw.switches` becomes one `{name, mode}`; `unreadableDraw` likewise. No new styles. Title and icon from side: `Fixers`/`git`, `Reviewers`/`git` (same icon; Brian can change it).
Visual fixtures: station ids and `s2Tile`. Test: `filters.view.test.tsx`-style render of each page shows its own switch and plates; a stack whose parent is on the other side draws as a root.
Gates: `g-fixers`, `g-reviewers`, `g-visual`, `g-types`, `bun run check-types:ui`, `bun run test:ui`. Screenshots per [[tend-browser-evidence-route]] in the slice's report.

### B1. Seat in the SDK and state (rating 2, independent of A)

`packages/tend/src/station-config.ts`, `station-admission.ts` (`STATION_AGENTS_KEYS`, validation: seat fence shape, ladder a non-empty string), `handle.ts` `ConversationSpawnDetails.seat`, `apps/daemon/src/state/state-document.ts` (`run.seat`, decoded as `pinned` is at `:1271`, added to the exact-keys list, no schema rung because it's additive; confirm with `state-document.test.ts`).
Test: admission refuses a seat with a bad fence; round-trips through the decoder; a pre-seat record reads.
Gate: `bun test packages/tend/src apps/daemon/src/state/state-document.test.ts` (it includes the SDK surface test `packages/tend/src/index.test.ts`), `g-types`.

### B2. Seat in resolution (rating 3, Opus, independent of A)

The 20 sites above. `Fence` lookups become `fenceOf({stationId, seat})`; `stationLadderNamed` takes the seat's ladder first. Spawn writes `run.seat`; refuse when the caller is an agent; `moveSession` drops it; revive/fork/switch keep it.
**The guarantee test** (`apps/daemon/src/conversations/agent-seat.test.ts`), one station, fence `pi`, one `lead` seat with Claude:
- spawn with no seat and `program:"claude-code"` is refused, with the fence's words;
- a seatless conversation's ladder walk never lands on a Claude rung, even with a Claude rung in the ladder and `tend-prs` exhausted;
- a seatless conversation cannot be pinned to the Claude ladder (`pinRefusalOf`), nor switched to Claude (`lib/switch-program.ts`);
- a seat session lands on rung 1, and on exhaustion moves Claude work → Claude own → litellm;
- an agent's spawn naming the seat is refused; an unknown seat is refused; a seat ladder missing from policy refuses, naming it;
- a moved seat session falls under the target's fence.

Gate: `g-seat`, `g-deps`, `g-types`. Check `grep -ri '\blead\b'` in the new core lines: zero.
Step: add one line to `backlog/rust-rewrite/issues/03-drift-from-plan-20261102.md`: "Port item (TS 2026-11): a station's seat, a kind of spawned session with its own fence and ladder (`StationSeat`). Rust D6 has one fence per station. Port when a garden needs an attended session in an automated station; automations are off on Rust until TS is deprecated."

### B3. Two leads on seats (rating 2)

`lib/lead.ts:143`: `spec.seat: string | null` (required; Workers' and Backlog's are `null`). `spawn` passes `seat` when set. `side.ts`: `lead.ref` `fixers-lead`/`reviewers-lead`, names `Fixers lead`/`Reviewers lead`, `seat: "lead"`. Fence as above from `settings.leadLadder`. `machine` must offer Claude: `profile.execution.machine()` for both sides, checked by the test. `lead-ref.ts` deleted; `LEAD_REF_OF_STATION` in Safety gets both. Skill `who:` line per side.
Test: `leads.test.ts` entries; `B/agent-policy.test.ts`: the setup's `workers` ladder fits the lead seat's fence and `fixers`' ladder fits the station's; `ladder-crossings` clean on the real file; a lead's spawn input carries the seat and a fixer's does not.
Gates: `g-root`, `g-others`, `g-fixers`, `g-reviewers`, `g-types`.

### C1. Reports: `committed` and `escalate` (rating 2)

`memory.ts`, `report.ts` (`reportInput`, new validation: `committed` needs a full SHA `head` + `summary`; `escalate` needs `tried` and `why`). `reportRefusalOf`: `pushed` and `ready` are refused from a session wearing the ref; `committed` and `escalate` only from the `fix` lane; `second-pass` only from its lane. `briefs.ts`: `fixBrief` and `draftRebaseBrief` become the only fix briefs, first-line for every session in the fix lane:
- `FIX_LANDING`, `LANDING_JUDGMENT`, `HELD_EXPLANATION`, `TO_WORKERS`, `ADR_PROPOSAL`, `ADR_PUSH` and the `push` option leave. New `FIX_COMMIT` says: commit on the branch, keep the checkout clean, do not push (the station does it), file `committed`.
- First line: "You are the first line on this fix: rebases, squashes, amends and small tests are yours. If it is not simple, file `escalate` saying what you tried and why you stopped."
- `guidedBrief` gets the same change. `escalationWords` is deleted with its only caller's escalation-to-fixer path; a guided session's `question` or `failed` now starts the second pass with that as its handoff.
- `reply` refuses outcome `fixed` from the ref.

Tests: the brief has no `git push` instruction and no routing words; `report.test.ts` shapes and refusals; a report from a pre-install session without the ref still settles. Gate: `g-fixers`, `g-rules`.

### C2. The `second-pass` lane (rating 3, Opus)

`lib/pr-station/second-pass.ts` (new): obligation, lane, brief, settle.

1. `committed` and `escalate` settle the same way: record `{assignmentId, handoff}` in `${statePath}.second-pass.json`, retain the assignment (`accounting.outcome` → `retain {phase:"second-pass"}`), and write `landing {by:"fix",land:false,heldFor:[],why:"second pass"}`.
2. Lane: `{name:"second-pass", switch:"fixing", needsWorker:true, rules:[isCaughtUp,isMine,isNotMerged,isNotMuted,isNotStopping,hasNoOpenQuestion,hasSecondPassOwed,isNotGivenUp,isProviderUp]}`. Owes `second-pass:<assignmentId>`. `work` calls `startWorker(pr,"second-pass",io,brief,null,fresh(),execution,{checkout: fix session's checkout})`: no model, so the ladder's Opus; wearing `commits-only`.
3. `secondPassBrief(pr, handoff)`:
   - Top: for `committed`, the first line's summary; for `escalate`, what it tried and why it stopped.
   - "You are the second pass. Read what is in this checkout against what the PR owes. If it is good, file it. If not, fix it yourself here, commit, then file it. Nobody else will touch this."
   - Do not push; the station does. Carries `LANDING_JUDGMENT`, `HELD_EXPLANATION`, `TO_WORKERS`, `question` with options other than `guided`.
   - Rebase-only (D14): compare with `git range-diff`, and file.
4. Report `second-pass`: `{head, summary, land, why, heldFor, replies}`. `head` must be a full SHA and equal the clone's HEAD (checked in settle).
5. Settle table in `second-pass.ts`, one row per arrow of the state machine. `Second pass` row in `SITUATIONS` with `why`/`whyNot`.
6. Push: `pushedByStation` extended, inside `core.effect`, attributed to the station. `why` is the second pass's. Replies post after.
7. Crash rule and stale rule in the tick. `isFixSwitchedOn` applies: the switch off stops new second passes, as it stops new fixes.
8. `fix` action: while a second pass is owed, press `second-pass`.
9. `SIDE_OF_LANE["second-pass"] = null`; not in `READS_ONLY`.

Reuse: `store.ts` `guided` block (`:1600`); `push.ts`; `isHeldAt`; `wallToLead` and `onStuck`.
Acceptance from both ends, in `second-pass.test.ts`, via the existing fake-world harness in `testing/`:
- fix owed → DeepSeek launch → `committed` → second pass starts in the **same checkout** as a **different session** with no model override → filed `land:true` → exactly one push of that SHA → `pushed` credited → head read → no further second pass;
- **no back and forth:** after any second-pass report, the DeepSeek session has received nothing;
- **takeover:** the second pass files a `head` different from `committed`'s → the station pushes the second pass's SHA;
- `escalate` → same lane, same checkout, brief carries `tried`, DeepSeek gets nothing more;
- `land:false` → `Fix ready`; Push press pushes that SHA;
- ADR: `land:true` still holds; a lead's Push refused; Brian's Push pushes;
- head moves mid-pass: no push, the same session told once, then its new `head` pushes;
- the session dies past the limit → `Gave up on the fix`, the lead mailed once, the commit left in the clone, no push; Fix press starts a new second pass, not a new DeepSeek round;
- crash after push, before credit: next tick credits, no second push;
- a later fix round at a new head wakes the DeepSeek session, not the Opus one;
- no brief or report contains a session id, lane name or "if no";
- bot rounds count one per fix;
- a moved Worker: wears the ref, `committed`, second pass, station push.

Gate: `g-fixers`, `g-rules`, `tooling/station-rules/*` (add `second-pass` to the soundness list).

### C3. Safety knows a first-pass session can't push (rating 1)

1. `lib/commits-only.ts`: `COMMITS_ONLY_REF`, `isCommitsOnly(caller)`, `COMMITS_ONLY_REFUSAL`.
2. `stations/safety/station.ts` `checked()`: the one line above, with `isUnderCommitsOnly` (the caller wears the ref, or a remembered ancestor did) and `brianSaid.ancestorsOf`.
3. `lanes.ts` `fixLane.work`, the second-pass `work`, the guided start, and `store.ts` `adopt` (D17): add the ref. `store.ts` `depart`: take it off.
4. `stations/safety/README.md`: one bullet under "How a call is judged".

Tests in `stations/safety/tend.station.test.ts`, beside the existing `fixer` caller (`:346`), same station, command and cwd in each pair:
- **a push from a session wearing `commits-only` (the DeepSeek fixer, and a moved Worker on any program) is denied**, with `COMMITS_ONLY_REFUSAL`, for `git push origin b`, bare `git push`, `git -C x push`, and MCP `push_files`, even with a rules file that allows them and with no lease in the book;
- **a push from the second-pass Opus session is denied** the same way;
- **a push from a session outside the fix lane (a Worker, and a self-review session) is allowed**, under the same rules file and book;
- a `commits-only` session's `git commit` is allowed;
- a sub-Worker of a `commits-only` session is denied on `git push origin b`, and a sub-Worker of a Worker outside the fix lane is allowed.

And in `second-pass.test.ts`: a new first-line spawn, an adopted Worker and the second-pass spawn carry the ref; a self-review spawn doesn't; `to-workers` takes it off; a woken first-line session is the same session, so keeps it. And in `apps/daemon/src/transport/procedures.test.ts`: an agent cannot change its own refs. If it can, stop and report: the ruling rests on this.
Gate: `g-others`, `g-fixers`, `g-rules`.

### C4. Held replies (rating 2)

Second-pass `replies` stored with `prepared`; posted through `writes.reply` after the push, `repliesAs` applied.  `resolve` for bot threads likewise. `pr-fix-agent` skill note in E3.
Tests: `talk-back.test.ts`-style: no `Fixed in` comment before the push; after it, one per thread; a hold posts nothing until Brian's Push. Gate: `g-fixers`.

### C5. The first-line launch (rating 1)

`WorkflowSettings.firstLine`, `Settings.firstLine`, `workflow-profile.ts:115`, `prs-settings.ts`. `fixLane.work` passes `launch` from it when starting a **new** session; a remembered session keeps its model. The ref itself is C3's. `example-settings.ts`. Tests: a new fixer's spawn carries the model and level; `null` carries none; a woken one carries none. Fails typecheck if the key is missing. Gate: `g-fixers`, `g-root`, `g-types`.

**The one real call (D16).** Brian approved exactly one. The reviewer runs it, not the builder, and never in a test:

1. In a throwaway copy of the Pi agent directory, add `"thinkingLevelMap": {"xhigh": "max"}` to `fireworks/global/deepseek-v4-1-flash` in `models.json`. `~/.pi` stays untouched.
2. Point Pi at that copy, then run: `pi --print --model litellm/fireworks/global/deepseek-v4-1-flash --thinking xhigh "Reply with: ok"`.
3. Works = exit 0, and an answer with no provider error. Paste it in the slice report.
4. If it works: add the map where the Pi catalog is built, following `pi/agent/extensions/lib/luna.ts:10`, in ai-sharing (E3). If it fails: no map, and the setting stays `xhigh`, which Pi runs as `high`. Report which. No second call without asking.

### D. Reviewers' model seam (rating 1, independent of B and C)

As above. Test: a review's spawn input carries no model today. Gate: `g-reviewers`.

### E1. State migration (rating 3)

`lib/pr-station/split-migration.ts`, pure partition plus file steps through injected files. Called by `load`.
Tests against a fixture old directory (build it from `testing/` and a real `decodeState`-valid file): every file row in the table; a PR with no last-read goes by lanes; partition of a full state then a load of each gives the same rows the old store showed, split; crash after each file then rerun gives the same bytes; a differing target refuses; a marker skips; a lease book holder rewrites once; source untouched.
Try it first on a copy of real devbox state, read-only, before E4 (risky part per the skill). `~/.config/tend/` is off limits: copy only with Brian's go.
Gate: `g-lib`, `g-fixers`, `g-reviewers`.

### E2. The retiring station (rating 2)

`stations/prs/{tend.station.ts,station.ts,tend.view.tsx}` as above, plus `lib`, `example-settings` links. Fence as today. Uses `tend.sessions.move`, `archive`. Workers' ref rewrite with its marker.
Tests: running sessions wait; resting ones move to the right side; the old lead is archived; second pass does nothing; `report` in flight reaches the new mailbox and settles there; other actions answer with the new name. `controllers-build` now lists 3 stations; acceptable for the release, and its `views-build` too.
Gate: `g-others`, `g-root`.

### E3. Mirror and install note (rating 2; Brian runs it)

Steps under "ai-sharing", in a branch there; `sync-setup --check` clean. `backlog/pr-stations/install.md` with the order, backups, what looks odd after (tabs gone, empty leads), and when to delete `stations/prs/` and the old state dir. Docs named in A4 finished here. Glossary and ADR: add `docs/adr/2026-11-03-fixers-reviewers-split.md` (seat, one engine, the gate), and `docs/agents/station-rules.md` recipes.
Gate: in ai-sharing, `TEND_REPO=<worktree> bun run scripts/test.ts contexts/fixers contexts/reviewers` (known drift per [[ai-sharing-lib-copies-diverge]] counted before and after), `prs-typecheck.sh`.

### E4. End to end (rating 2)

`tests/acceptance/fixers-reviewers.test.ts` with the two stations loaded in one daemon harness (`rules-engine-lab` style): old state dir present, boot, each station's page right, one PR of each kind through one lane. Then manual QA on an isolated daemon, never the installed app ([[tend-mobile-emulator-route]] has the isolation recipe). Then the mirror's lane. Gates: `g-wide`, `g-seat`, `g-visual`, `g-rules`, `g-deps`, `g-types`.

## Tests: what each suite becomes

- **Not divided:** `ticks`, `tend.view`, `presses`, `sync-behavior`, `page`, etc. move with A1 and run under `UNSPLIT`. They still prove the engine.
- **New, per side:** `side.test.ts`, `shared-read.test.ts`, `split.test.ts`, `second-pass.test.ts`, `split-migration.test.ts`, plus daemon `agent-seat.test.ts`.
- **`agents.test.ts`** pins `PRS_AGENTS`; it becomes the side's fence with the seat.

## Leanness pass on this plan

Read against `leanness-review`, every piece checked for a documented need. **Cut:**

| Cut | Why, and what does it instead |
|---|---|
| Dividing `store.ts` and the suites into two | ~12,000 lines of source and the big suites reshaped for no behaviour; see deletion test |
| Author-split GraphQL queries | Would change the most-tested read; `last-read.json` already publishes it |
| Lock-and-cache shared reader | Crash handling for symmetry nobody needs; one owner is simpler |
| A second setting for the Opus route | The ladder's first rung is already Opus; only DeepSeek needs a value |
| A lane per handoff | `committed` and `escalate` start one lane (D6) |
| Read rounds, `MAX_ROUNDS`, `Out of rounds`, `revision-loop` use, `earlierRoundWords`, findings back to DeepSeek, a fresh read of a takeover (second draft) | Brian's ruling: no back and forth (D15) |
| `committed.replies`, reply stored from the fixer | Only the second pass knows what goes out; it files them |
| An Opus-fixer path inside the fix lane, `escalationBrief`, today's `pushed`/`ready` from fixers, `Push it.` fallback, `escalationWords` | One route: the fix lane commits, the second pass files, the station pushes |
| Lease changes | Station pushes are already unconstrained by holders; the second pass isn't a holder |
| Seat keys in a ladder's `stations` list (`"fixers/lead"`) | Key parsing and a Settings change; naming the ladder on the seat needs neither |
| A seat argument on `sessions.move` | One old lead; archive it (D8) |
| Moving clones | Absolute paths in live sessions (D10) |
| A core migration | "prs" can't enter core; station code does it |
| Long-lived `actions.prs` aliases | Retiring station's one-line refusal suffices for a release |
| Renaming `PRS_*` env and `prs-settings.ts` | They mean pull requests (D9) |
| Removing `guided` | Not asked; name it: could be retired later now the fixer is already the cheap one |
| Reviewers having its own read/write actions | Same module twice on a second name (D3) |
| Station-side push blocks: dead `pushurl`, dropped grants, a lease rule, `gh api` patterns (first draft) | Brian's ruling: Safety knowing is enough |
| Complexity measure, even a stub setting | Ruling 5 says stop at the seam |

**Kept, with its need:** `PrSide` (2 adapters), `UNSPLIT` (keeps 4,000+ existing tests as they are), `commits-only` ref (the one fact Safety needs), `split-migration` (ruling 1), retiring station (only way to move live sessions without core).

**Checked and clean:** push (`push.ts`, unchanged in shape), land rule (`LANDING_JUDGMENT` reused), read seam (`last-read`), and worker start (`startWorker`'s `launch`).
