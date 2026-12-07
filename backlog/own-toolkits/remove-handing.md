# Remove handing and open tools; the Reviewer reads the pull request itself

Status: ready-for-agent
Project: own-toolkits

Rulings, 6 Dec 2026 (Brian): handing, parts, open tools and the hander identity are removed. A role picks a toolkit's tools directly, the toolkit's store records the job, and its tools check that record. Tools run as whoever called them. The reviewer is never handed the diff: it reads files and the diff itself. Answered questions: live Reviewers and Readers are ended by hand before Refresh (no migration); Brian's folder is updated and pushed in the SDK slice; a hand-started Reviewer is simply refused (no new role field). Leans taken: if the first turn can start before the pin, TendyStart takes a required reads pin; the lead ends a Reviewer after it posts; pr.startReviewer takes the role.

# Plan: remove handing and open tools, and let the Reviewer read the pull request itself (revised)

This revision is based on `tend-handed` at `a2098e9a97`. Besides the three critiques, I checked these spots in the code myself:

| Spot | What it shows |
|---|---|
| `tendies/index.ts:1475-1484` (`mayEnd`) | A Tendy cannot end itself |
| `place.ts:8, 41-45` | A role that works in a `reading` exists |
| `real.ts:560-566` | `refreshed` runs a forced detached checkout and a clean |
| `real.ts:582-599` | A reading always moves to `DEFAULT` |
| `real.ts:657-658` | Moving a detached worktree is refused |
| `registry/index.ts:232` | Open picks are the only thing hiding Reviewer and Reader from the spawn list |
| `owing.ts:66-74` | Trouble needs handing only when it is shown to someone other than the caller |
| `review-loop:179/260/332`, `step-back:230` | Callers of `trouble` |

I changed nothing and ran no tests.

## 1. The new model

There is one identity. A tool runs as whoever called it. There are no parts, no `handedBy`, no `madeBy {kind:"handed"}` and no open tools.

- **A job is a record in the toolkit's own store.** The toolkit starts a Tendy with an ordinary `tend.start`, in a role that picks the toolkit's tools by name. Then it writes `job → Tendy` into its own store. Each of its tools reads that record and refuses in plain words when there is none.
- **Only the lead's code ends a job.** That code is a toolkit listener running as the lead, or the lead's next call. Core gets no "a Tendy may end itself" rule.
- **The Reviewer is never handed the diff.** It works in a `reading`: a checkout that code owns, refreshed by force, where edits are refused. pr's code pins that reading to the pull request's head before the Reviewer's first turn. The Reviewer then reviews like a person:
  - it reads files with Read and Grep;
  - it runs `git diff <base>...HEAD` and `git log`;
  - it runs the tests;
  - it uses `pr.view` for the discussion and `pr.logs` for CI;
  - it posts with `pr.review`, naming the commit it read.
- **The reminder moves into pr.** pr's `watching` listener checks each Reviewer's job record. Core owes is deleted.

```
 Gardener ──pr.startReviewer{owner,repo,number,role}──▶ pr code (runs as the Gardener, R's parent)
                                    ├─ GitHub facts: open? head, base
                                    ├─ tend.start({role, parent: me, brief, machine:null, route:null, once:null})
                                    ├─ tend.moveReading(R, {kind:"commit", commit: head,
                                    │        from:{kind:"remote", refs:[refs/pull/N/head, refs/heads/<base>]}})
                                    └─ store review/<R> = {owner, repo, number, reminded:"none"}

 R, in its reading (pinned; every turn starts at the pin):
       Read / Grep / git diff <base>...HEAD / git log / tests / pr.view / pr.logs

 R ──pr.review{owner,repo,number,commit,verdict,body,comments}──▶ pr code (runs as R)
       ├─ person press, or review/<R> names this pull request        no  ─▶ denied
       ├─ commit == R's pinned commit                                 no  ─▶ invalid
       ├─ GitHub head == commit?                                      no  ─▶ moveReading(R, new head);
       │                                                                     refused "head moved to X, your
       │                                                                     checkout now stands at X"
       └─ post (or a verdict comment when the signed-in account opened it); store posted/<R> = commit

 pr.watching (runs as the lead) on a child going idle:
       review/<R>, R has had turns, no posted/<R> at the head
           ─▶ reminded "none": mail R and set "once"
           ─▶ reminded "once": tend.trouble(ask, as the lead) and set "asked"
       a reading: record whose holding is gone, or readFirst is off ─▶ end that Reader
```

## 2. The tools after the change

### Reviewer (pr)

| Tool | Input | What it does and answers | Refusals |
|---|---|---|---|
| `pr.startReviewer` (the lead picks it) | `{owner, repo, number, role}`, all required | Reads GitHub's facts, starts `role` (which must be a reading role that picks `pr.review`), pins its reading at the head and fetches the base ref too, then writes `review/<R>`. The brief names the pull request, the base and the head commits, and says to use `git diff <base>...HEAD`. Answers `{started}`. | not a Tendy; no repository chosen; another repository; the role does not pick `pr.review` or does not work in a reading; closed or merged; unreachable (GitHub or the fetch; R is ended) |
| `pr.review` | `{owner, repo, number, commit, verdict:"approve"\|"comment"\|"request-changes", body, comments:[{path,line,body}]}`, all required | Admitted for the person's press, or when `review/<me>` names this pull request. Checks `commit` against the pinned commit and GitHub's head. It takes over `OWN_PULL` and `STANCE` from `postOf`. Writes `posted/<me>`. Answers `{reviewed, url, progress}`. | denied ("not yours to review"); invalid ("not the commit your checkout stands at"); head moved (the reading is moved to the new head first and the words say so; this replaces today's `pr.diff` words in `reviewOnGitHub`) |

- There is no `pr.reviewing` tool. Placing the checkout is part of the start, which removes the first-call ritual (leanness 1).
- The job record is `{owner, repo, number, reminded:"none"|"once"|"asked"}`. It has no `lead`, because `parent` already says who the lead is, and no `at`, because the daemon's pin is the one record of where the checkout stands (flow 3).
- The Reviewer's picks are: `pr.review`, `pr.view`, `pr.logs`, `tendy.proposeName`, `files.give`, `databases.*`, `board.note`, `board.erase`.
  - `pr.diff` and `pr.find` are dropped.
  - The role becomes `worksIn: {kind:"reading"}` with `programTools:"all"`. `holding.ts:223` already refuses a reading role's edit calls in code.

### The core addition: a pinned reading (replaces `WorktreeMove "at"`)

- **New type** `ReadingAt = {kind:"tip"} | {kind:"commit"; commit; from: {kind:"remote"; refs: readonly RefName[]} | {kind:"clone"}}`.
  - `remote` covers pull requests, including forks through `refs/pull/N/head`, plus the base ref.
  - `clone` covers a local commit, such as Upkeep's Builder hand-in, using the object store the clone shares.
- **SDK:** `tend.moveReading(tendy, at)`, admitted for the Tendy itself or its parent, the same rule as `moveWorktree`. It answers `{commit}`.
- **Daemon:** keeps the pin on the Tendy's record. `ready()` and `readIn` pass the pin to `repo.read` before every turn instead of `DEFAULT`.
- **Repo:** `read(dir, at, pin, signal)`.
  - For `remote`, it fetches the refs, refuses unless the commit is present afterwards, then runs `refreshed` (forced detached checkout plus clean).
  - For `clone`, it checks that the commit is present.
  - It answers the commit it placed.
- **Tests** go in `packages/repo/src/contract.ts`, so the real repo layer and the fake are held to the same rules.
- **What this avoids:** the detached-move refusal (flow 1), the dirty-tree stall (flow 2), the missing `leaving` argument (flow 12) and the `branch`-required `WorktreeHere` (completeness 6).

### Reader (pr)

| Tool | Input | What it does | Refusals |
|---|---|---|---|
| `pr.read` | unchanged | `tend.start` instead of `startHanded`. `orphanOf` adopts only an unnamed Reader of this pull request: it tests the role and that no other `reading:` record names it. | unchanged |
| `pr.unread` (`defineTool`) | `{}` | Finds the `reading:` record with `reader === me`, takes the pull request from the key, and shows `record.waits` minus the verdicts. It reads no rulings, so the Reader's garden cannot change what it shows (flow 10). | gone ("no pull request's findings are yours to read"); today's refusals |
| `pr.judge` (`defineTool`) | `{finding, verdict, why}` | Same lookup, then `notShown`, `notWaiting`, `wordsMoved` and `keepVerdict`. | as today |

- The `reading:` record shape does not change, so records already stored still decode (flow 11, leanness 8).
- `readerLife` is deleted. pr's `watching.when` is widened so that, running as the holder, it ends stale Readers (flow 6).
- `READING` becomes the reader role's skill.

### Upkeep, step-back, review-loop and reviewers (`tests/own`)

Each toolkit declares its own roles in `tests/own/roles` and records its jobs in its own store. Part listeners become toolkit listeners whose `when` reads the job record. Part skills become skills of the new roles.

- **Upkeep:**
  - New role `upkeep-reviewer`, in a reading pinned at `{kind:"commit", from:{kind:"clone"}}`, with a new `upkeep.review {commit, verdict, body}`.
  - The `building` skill goes to `upkeep-builder`.
  - `gitRan` and `headOf` are re-pointed from the hander's checkout to the lead's own.
- **Step-back:** the advisor role picks `step-back.*` and gets the `stepping-back` skill. `DROPPING` ends the job record.
- **Review-loop:**
  - One `loop-builder` role picks both the author and the fixer tools. The job state in the store decides which of those tools admit the caller, so there is no role change.
  - `loop-reviewer` starts through `pr.startReviewer {role:"loop-reviewer"}`.
  - The `unreviewed`, `finished` and `ready` listeners run as the lead.
  - The forked start drops its `once` key, so the SDK does not change for it.
- **Reviewers:**
  - `pull-reviewer` becomes a reading role started through `pr.startReviewer`. It posts with `pr.review` itself, and the held-draft press is the person's press.
  - The checker role picks `pr.unread` and `pr.judge` directly.
  - `checked` and `life` become lead listeners; `checking` and `post-or-hold` become role skills.
  - The `review.work` answer at `:764-772` is deleted.

## 3. Owes and trouble

**Owes: core owes is deleted, and the reminder is kept in pr.** This answers ruling 5 and accepts flow 5.

- **What goes:**
  - `owing.ts` owes;
  - `apps/daemon/src/owing/index.ts`;
  - `missed*` and `tendies/handed.ts`;
  - `Held.owes`;
  - `runtime/index.ts:311`;
  - compose `:644/657`;
  - the bench and garden counters.
- **What replaces it:** pr's `watching` (above) reminds once and then asks once. It counts per job, not per role, so:
  - it stops once a review is posted;
  - it never nags a Reviewer started by hand;
  - it never nags a Reviewer belonging to another toolkit.
- **Cost:** one store field and one branch in `watching`, against about 200 core lines removed and no field added to roles.
- **Other reminders:** review-loop's reminder test (compose 10828) moves to its own listener. Step-back's advisor gets no reminder unless a test asks for one.

**Trouble: it stays, but is raised only on the caller** (completeness 1). The non-handed path already works this way (`alive.id === owner`).

- `tend.trouble(trouble)` takes no `named` list. `nearest`, `Named`, `Showing`, `troubleRow` and the board fallback go.
- Review-loop raises from the lead's own listeners. Step-back already raises on `[me]`.
- The stubs are updated: `tests/by-hand/push-pr.ts:137` and `listeners/index.test.ts:258`.

## 4. The SDK change

- **Removed value exports:** `fill`, `voiceOf`. They are recorded in a new `GONE` table with their original `since` and `goneAt: 18`.
- **Removed types:** `Fill`, `Named`, `HandedStartAsked`, `OpenTool` and `PartName`. `Trouble` stays.
- **`Tend`:**
  - loses `startHanded`, `hand`, `takeBack` and `holds`;
  - gains `moveReading`;
  - `trouble(trouble)` loses `named`.
- **`Host.start`** loses its third argument.
- **`Toolkit` / `ToolkitDeclaration`** lose `parts`, `opens` and `Ps`.
- **`MadeBy`** loses `handed`.
- **`RoleDeclaration`** does not change: no `owes`.
- **`asItsTendy`** merges with `byItsOwn` / `byItsTendy` into one rule: a Tendy caller acts as itself. `DRAWN_IN_ITS_OWN_NAME` goes, and the "…and a part's hander" wording goes from `tend.ts:382-396`, `land.ts:5`, `tend.ts:333` and `moves.ts:255`.
- **`SDK_INTERFACE` goes from 17 to 18.**
- **`Signature`** gains a required `gone`. Kit signatures pass `[]`.
  - `signatureProblems` checks order over `signed` minus `gone`, that a gone name is not exported, and that `since < goneAt ≤ version`.
  - `latest` counts `goneAt`.
  - Red tests: the real record passes; a gone name that is still exported fails; a `goneAt` above the version fails.
- `GONE` has no loader reader. A folder that still uses `parts` fails on the type or the import (leanness 5).

## 5. Slices in build order

Every slice ends with `check-types`, `check-deps` and `bun run test` green, and every test stays under 2 s.

1. **Trouble raises on the caller.**
   - Rewrite review-loop `:179/260/332`, step-back `:230` and the two stubs.
   - Delete `nearest`, `Named`, `Showing`, `troubleRow` and contract tests 2501-2512, 2755, 2772 and 2785. Rewrite one test as "raised on the caller".
2. **Pinned reading (core).**
   - Add `ReadingAt`, the repo `read` pin and the daemon pin used by `ready()` and `tend.moveReading`.
   - Red tests in the repo contract, with a local bare remote that carries `refs/pull/7/head` and a moved base:
     - the reading stands detached at the commit;
     - the base commit is present;
     - a missing commit is refused;
     - a `clone` pin works with no fetch;
     - a dirty tree is overwritten;
     - `{kind:"tip"}` goes back.
   - Runtime contract tests:
     - a Tendy and its parent may move the pin, and anyone else is denied;
     - the next turn starts at the pin;
     - a Reviewer started on daemon A finds `review/<R>` on A;
     - the first turn after `tend.start` + `moveReading` stands at the pin (see question 2).
3. **pr Reviewer.**
   - The reading role, `pr.startReviewer {role}`, placing the checkout and the job record, `pr.review`'s checks and re-placing on a moved head, `posted/<R>`, and the reminder in `watching`.
   - Red tests:
     - no patch text reaches the Reviewer;
     - a wrong commit is refused;
     - a moved head re-places the checkout and refuses;
     - an idle Reviewer is mailed, then asked;
     - after posting, nothing happens.
   - pr stops using `reviewerPart`, `workOf`, `postOf` and `handedPull`. `mayReview` drops `|| handed`.
   - Rewrite `roles/reviewer`, `reviewing.test`, `gardener` 161, `openings` 71, `progress.test.ts:28` and `roles/fixer:272`.
4. **pr Reader.**
   - `defineTool`s, the `waits`-based lists, `orphanOf` exclusion, the `watching` sweep, deleting `readerLife`, and the `READING` skill.
   - Red tests:
     - a Tendy with no record is refused;
     - when the holding is lost, the Reader ends;
     - when readFirst is off, the Reader ends;
     - an orphan of another pull request is not adopted.
   - Also covers `pr-reading.test.ts:57-59` and `pr/index.test.ts:85-90`.
5. **Step-back** (as in section 2). The 18 tests are rewritten.
6. **Upkeep.** Keeper 344; review 23/72/115/211/228/251/311/338; stage 40; compose 14294.
7. **Review-loop.** 144…943, `breakOnce` at about 359, compose 10572, and 10828 moved to its own listener.
8. **Reviewers.** The 33 tests, `fixtures.ts:13`, `guarding.test.ts:13`, and the `tests/own/README.md` lines (15, 137-155, 170, 211-219, 242, 302-310, 342-343).
9. **Delete handing, open tools, core owes and `toolkits/review`.**
   - This covers every core inventory row and the sites completeness 13 names: `boards/index.test.ts:599-641`, `call.test.ts:372`, `push-pr.ts:118-120`, `words.test.ts:13/23`, `settings/change.ts` (`readPort`, `changePort` and `askPort`, each through `asItsTendy`) and `plugins.ts`.
   - `parts: {}` is removed with one `sed` pass, then the diff is reviewed.
   - `once.ts` still decodes old records, and `sameAsk` ignores stored `parts` (completeness 8).
   - Record `GONE`, set SDK 18, and add the signature tests.
   - Grep check scoped to `packages/tend`, `apps/daemon` and `toolkits`: `startHanded|handedBy|takeBack|\bfills?:|kind: "handed"|voiceOf|owes`. Pipe `handed`, `machines/placer`, kit `PartName`, `fixture-toolkit` `takeBack`, `YourFolderFrom` and `Holdings.fills` are out of scope.
   - Phone and Mac ship together, because the wire changed.
10. **Words and docs.**
    - `AGENTS.md:48`.
    - Glossary `backlog/gardens/README.md:39-42, 305-306`: Part and Hand become "Job: a toolkit's store records which Tendy holds which piece of work; its tools check that record".
    - Superseded notes dated 6 Dec in `own-toolkits/spec.md`, `plan.md` and `decisions-2026-11-23.md` (H2…H11).
    - Tickets: own-toolkits/04 (wontfix), 12, pull-requests/15, toolkit-plugins/21, garden-memory/08, gardens/07.
    - Check `check-tree`.

## 6. Risks, and what I did with each critique

**Risks**
- **First turn before the pin.** If `tend.start` begins R's first turn before `moveReading` lands, that turn reads the default tip. Slice 2's test settles this (question 2).
- **The reminder depends on `watching` firing when a child goes idle.** Slice 3's red test proves it before slice 9 deletes core owes.
- **The Reader's `waits` must carry the finding words that `pr.unread` shows.** If they do not, read rulings by the holder's standing garden instead (flow 10, which I accepted as plausible).

**Critique dispositions** (C = completeness, F = flow, L = leanness)

| Critique | Disposition | Why |
|---|---|---|
| C1 | accepted | Trouble has callers. It is kept, but raised on the caller only. |
| C2 | accepted | `pr.startReviewer` takes `role`, so other toolkits reuse pr's job record. |
| C3 | accepted | Only the lead's code ends a job. A core "end yourself" rule is rejected because it adds a rule that listeners make unnecessary. |
| C4, C5 | accepted | Each `tests/own` toolkit gets its own roles, listeners and skills. |
| C6, F1, F2 | accepted | A pinned reading replaces `WorktreeMove "at"`. |
| C7, F7, F8 | accepted | The pin source is `remote` (with the base ref) or `clone`. |
| C8 | partly accepted | The once comparison ignores stored parts. Live state is question 1. Owes on roles is gone, so the folder break narrows to `parts`. |
| C9, F4, F5 | accepted | Core owes is deleted, and the reminder is per job in pr. |
| C10, F10 | accepted | The Reader judges against the recorded `waits`. |
| C11 | accepted | `orphanOf` excludes Readers named by another record. |
| C12, F9 | accepted | The start, the store and R stay on one daemon. Risk 7 is dropped, and a test is added. |
| C13 | accepted | The named sites are placed in slices 3, 4 and 9. |
| C14 | accepted | The grep check is scoped. |
| C15 | moot | There is no `owes` field any more. |
| F3 | accepted | There is no `at` in the store. The daemon's pin is the truth. |
| F6 | accepted | The `watching` sweep replaces patching each let-go path. |
| F11 | accepted | The pull request comes from the key, and the record shape does not change. |
| F12 | accepted | There is no `leaving` argument, and the head-moved words are new. |
| L1, L2, L5, L6, L7, L8, L9, L10 | accepted | — |
| L3 | rejected | Fetching refs brings fork heads and the base without server config. The FETCH_HEAD-equals check becomes "commit present after fetch". |
| L4 | superseded | By deleting core owes. |

## Questions for the owner

1. **Live Reviewers and Readers at install.** They hold `reviewing/*` and `handed/*` records that the new code ignores.
   - Recommended: end them by hand before pressing Refresh, with no migration code.
   - The alternative is a one-time boot step that ends them and drops `handed/*`.
2. **What if the first-turn race is real?** If slice 2 shows R's first turn can start before its pin lands:
   - Recommended: `TendyStart` gains a required `reads: ReadingAt` (`{kind:"tip"}` for everyone else), so the pin is set before the first turn.
   - The alternative is to start R with no first turn and mail it the brief after the pin. That depends on how `tend.start` behaves, so it is riskier.
3. **Your folder repository.** Its toolkits declare `parts: {}`, so SDK 18 breaks them at load. Recommended: update the folder in the same session and push it before Refresh, and rely on the type error with no loader words.
4. **Reviewer and Reader on the spawn list.** With open picks gone, a person or a Gardener can start them by hand. Their tools then refuse ("no pull request is yours to review") and nothing reminds them.
   - Recommended: accept that refusal and add no new role field.
   - The alternative is a required `startedBy: {kind:"anyone"} | {kind:"toolkit"; toolkit}` on every role.
5. **Ending a Reviewer after it posts.** Recommended: leave that to the lead, through `endReviewing`, as today, with no auto-end. There is also no head-moved mail: `pr.review` re-places the checkout at the moment it matters.
6. **`pr.startReviewer {role}` for other toolkits.** Recommended: keep `role` as a required input, admitting any reading role that picks `pr.review`. That way upkeep, review-loop and reviewers share pr's job record and checks, and no cross-toolkit seam is needed. The alternative is that those examples post through their own tools.
## Decided during the build (7 Dec)

- Slice 2: a start names its reading (`TendyStart.reads`, required); an agent's `garden.start` reads the tip and may not pin.
- Slice 3: `pr.review` learns where the Reviewer's checkout stands through one SDK read beside `moveReading`: `tend.readingOf(tendy): ReadingAt`, open to the Tendy itself and the one above it. The daemon's pin stays the one record; the job record holds no commit.
- Slice 3: `pr.review`'s `body` and `comments` are required inputs, and every caller passes them.
- Slice 3: the reminder to an idle Reviewer that has not posted runs on pr's existing `watching` look (every 15 minutes): one mail, then one ask to the person, and nothing once a review is posted.
- Order: slice 3 cannot land alone (the shipped Reviewer's users in slices 5–8 still start it as a handed part). Slices 3–8 are built on the branch in order, one or more commits each, and land on main together once the whole suite is green. No temporary bridges. Slices 9 and 10 land on their own after.
