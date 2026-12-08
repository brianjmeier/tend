# Remove handing and open tools; the Reviewer reads the pull request itself

Status: done
Status was: ready-for-agent
Project: own-toolkits
Landed: 05a2d2df53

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

- **Removed value exports:** `fill`, `voiceOf`. They are recorded in a new `GONE` table with their original `since` and `goneAt: 23`.
- **Removed types:** `Fill`, `Named`, `HandedStartAsked`, `OpenTool` and `PartName`. `Trouble` stays.
- **`Tend`:**
  - loses `startHanded`, `hand`, `takeBack` and `holds`;
  - gains `moveReading`;
  - `trouble(trouble)` loses `named`.
- **`Host.start`** loses its third argument.
- **`Toolkit` / `ToolkitDeclaration`** lose `parts`, `opens` and `Ps`.
- **`MadeBy`** loses `handed`.
- **`RoleDeclaration`** does not change: no `owes`.
- **`asItsTendy`** stays the one rule, and `byItsOwn` / `byItsTendy` in `openTend` fold into it: a Tendy caller acts as itself. Main signed `asItsTendy` at SDK 22 with its `personsCard` argument, and a press still acts as whoever drew it, so only its `madeBy.kind === "handed"` path goes, with the handed case of `its-tendy.test.ts`. `DRAWN_IN_ITS_OWN_NAME` goes, and the "…and a part's hander" wording goes from `tend.ts`, `land.ts`, and `moves.ts`.
- **`SDK_INTERFACE` goes from 22 to 23.**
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
   - This covers every core inventory row and the sites completeness 13 names: `boards/index.test.ts:599-641`, `call.test.ts:372`, `push-pr.ts:118-120`, `words.test.ts:13/23`, `settings/change.ts` (`readPort`, `changePort` and `askPort`, each through `asItsTendy`), `packages/tend/src/its-tendy.test.ts` (its handed case) and `plugins.ts`.
   - Main split `compose.test.ts` (7 Dec): the handing fixtures (`parts:`, `startHanded`, `owes:`, `review.work`, a `crew` toolkit's `work` part) now sit in `compose-listeners.test.ts`, `compose-services.test.ts`, `compose-upkeep-b.test.ts`, `compose.test.ts` and `test-support/compose-harness.ts`, `compose-upkeep-harness.ts`, `compose-peer-harness.ts`; grep them there, not by the old line numbers.
   - `parts: {}` is removed with one `sed` pass, then the diff is reviewed.
   - `once.ts` still decodes old records, and `sameAsk` ignores stored `parts` (completeness 8).
   - Record `GONE`, set SDK 23, and add the signature tests.
   - Grep check scoped to `packages/tend`, `apps/daemon` and `toolkits`: `startHanded|handedBy|takeBack|\bfills?:|kind: "handed"|voiceOf|owes`. Pipe `handed`, `machines/placer`, kit `PartName`, `fixture-toolkit` `takeBack`, `YourFolderFrom` and `Holdings.fills` are out of scope.
   - Phone and Mac ship together, because the wire changed.
10. **Words and docs.**
    - `AGENTS.md:48`.
    - Glossary `backlog/gardens/README.md:39-42, 305-306`: Part and Hand become "Job: a toolkit's store records which Tendy holds which piece of work; its tools check that record".
    - Superseded notes dated 6 Dec in `own-toolkits/spec.md`, `plan.md` and `decisions-2026-11-23.md` (H2…H11).
    - Tickets: own-toolkits/04 (wontfix), 12, pull-requests/15, toolkit-plugins/21, garden-memory/08, gardens/07.
    - Check `check-tree`.

### Landed

| Slice | Landed |
|---|---|
| 1. Trouble raises on the caller | 7091c7ffd4 |
| 2. Pinned reading | 4c3b8f6cc6 |
| 3 to 8 and R, as one group | c11bf19df2 |
| 9. Delete handing, open tools, core owes and `toolkits/review` | 9084e408a0 |
| 10. Words and docs | 05a2d2df53 |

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
3. **Your folder repository.** Its toolkits declare `parts: {}`, so SDK 23 breaks them at load. Recommended: update the folder in the same session and push it before Refresh, and rely on the type error with no loader words.
4. **Reviewer and Reader on the spawn list.** With open picks gone, a person or a Gardener can start them by hand. Their tools then refuse ("no pull request is yours to review") and nothing reminds them.
   - Recommended: accept that refusal and add no new role field.
   - The alternative is a required `startedBy: {kind:"anyone"} | {kind:"toolkit"; toolkit}` on every role.
5. **Ending a Reviewer after it posts.** Recommended: leave that to the lead, through `endReviewing`, as today, with no auto-end. There is also no head-moved mail: `pr.review` re-places the checkout at the moment it matters.
6. **`pr.startReviewer {role}` for other toolkits.** Recommended: keep `role` as a required input, admitting any reading role that picks `pr.review`. That way upkeep, review-loop and reviewers share pr's job record and checks, and no cross-toolkit seam is needed. The alternative is that those examples post through their own tools.
## Decided during the build (7 Dec)

- Slice 2: a start names its reading (`TendyStart.reads`, required); an agent's `garden.start` reads the tip and may not pin.
- Slice 3: `pr.review` learns where the Reviewer's checkout stands through one SDK read beside `moveReading`: `tend.readingOf(tendy): ReadingAt`, open to the Tendy itself and the one above it. The daemon's pin stays the one record; the job record holds no commit.
- Slice 3: `pr.review`'s `body` and `comments` are required inputs, and every caller passes them.
- ~~Slice 3: the reminder to an idle Reviewer that has not posted runs on pr's existing `watching` look (every 15 minutes): one mail, then one ask to the person, and nothing once a review is posted.~~ Replaced by slice R.
- Order: slice 3 cannot land alone (the shipped Reviewer's users in slices 5–8 still start it as a handed part). Slices 3–8 are built on the branch in order, one or more commits each, and land on main together once the whole suite is green. No temporary bridges. Slices 9 and 10 land on their own after.
- Slice 7: the loop's Builder, role `loop-builder` in `tests/own/roles`, starts from its brief alone with `tend.start`, once by its key, telling its starter. `startForked` takes no key and refuses a program that cannot fork, so the loop has one start, kept by key, on every program.
- Slice 7: the loop's Reviewer is the stock `reviewer`, started by the Builder through `pr.startReviewer`, so the Builder is its starter and is woken by its verdict. No `loop-reviewer` role: it is the same job. `review-loop.handIn` takes only the pull request's link; work with no pull request is not reviewed.
- Slice 7: each hand-in starts a new Reviewer at the pull request's head and ends the one before. The listener `reviewed` runs as the Builder, the Reviewer's starter: it keeps the verdict from the Reviewer's result and ends it. `ready` runs as the Builder too, which picks `pr.gates` and `pr.ready`; questions are raised on the Builder.
- Slice 7: an approved Builder keeps its role, so the stock Fixer's letters about what its pull request owes no longer reach it.
- Slice 7: a call a tool makes as its caller is that caller's call: with reviewing on, the `pr.startReviewer` a hand-in makes is judged as the Builder's.


## Slice R and its edits (7 Dec)

# Slice R: a started Tendy's result reaches the Tendy that started it

Text to append to section 5 of `backlog/own-toolkits/remove-handing.md`, followed by the edits it implies for the other slices.

---

**R. A finished Tendy wakes the Tendy that started it.** Build it on `brian/handed-not-its-tendy` after slice 4 and before slice 5. It lands with slices 3–8. It answers the 7 Dec rulings 1–6, replaces the reminder slice 3 put in `watching`, and replaces the reminder slice 5 planned for the advisor.

**Who is in scope: the starter says so, in code.**
- `TendyStart` gains a required `tells: "starter" | "nobody"`. It works like `reads`:
  - `StartAsk` omits it. `garden.start` and `garden.fork` always set `"starter"`. `tendies.start` from the app or a press always sets `"nobody"`.
  - A toolkit's `tend.start` names it. A supervisor helper that names `"starter"` is refused as invalid. `startHanded` omits it and sets `"nobody"`.
- When a Tendy starts a Tendy with `"starter"`, the roster writes the part `finishing/<tendy>`. **The scope is whether that part exists.** No field is added to `Live`, and old records need no decoding.
- The Tendy woken is the one that called the start. For a start "beside", that is the starter, not `parent`: ruling 1 calls the starter its parent. Mail goes only to the starter, so a grandchild never wakes its grandparent.
- **Toolkit choices:**

  | Start | `tells` |
  |---|---|
  | `pr.startReviewer` | `"starter"` |
  | `pr.read` (Reader) | `"nobody"`: pr's look owns its hand-back |
  | orphan Fixer | `"nobody"` |
  | safety-rules helpers | `"nobody"` |
  | follow-ups, upkeep, review-loop, step-back | decided in their slices below |

**The part.**
```ts
type Round = { readonly n: number; readonly state: "open" | "reminded" | "closed" }
type Finishing = { readonly starter: TendyId; readonly round: Round; readonly told: ResultId | "none" }
```
`finishing/<tendy>` joins `keptFor` (`tendies/index.ts:425`) and the clear at `:1528`. It survives a restart.

**What turns tell.** In `packages/programs/src/index.ts` `TurnEvent`:
- `ended` gains `begun: Hand | {kind:"program"}`.
  - The value comes from the `Live` record, set in `begin()` from `delivery.by`. A turn the program starts itself (`turns/index.ts:914`) is `{kind:"program"}`.
  - Words steered into an open turn do not change `begun`.
- `ended` also gains `after: "nothing" | "queued" | "background"`. Turns decides it at the moment it tells `ended`: a non-empty queue gives `"queued"`, otherwise a running background level gives `"background"`.
- New event `{kind:"background"; work:"none" | "running"}`, told whenever the level changes.
- Turns resets the level to `"none"` on exit and on launch, and tells that reset if the level was `"running"`.
- **Claude Code:** `ProgramEvent` gains `{kind:"background"; work}`. `system()` maps `background_tasks_changed` to `"running"` when `tasks` is non-empty, ambient tasks included: ambient watchers such as Monitor wake the session too. No other adapter emits the event.

**The rule.** The new module `apps/daemon/src/finishing/index.ts` sits beside `owing`. It judges a Tendy that has a part on four occasions:
- `ended` with `of:"work"`;
- `background: none` while no turn is open;
- once per Tendy at `follow` start (the boot sweep);
- when the result changes.

Each judgement runs these steps in order:

1. **Stopped** (`how:"stopped"`): close the round and mail nothing. The person took over. A result left later is still passed on.
2. **Reopen.** If the turn was begun by mail from the starter and the round is `closed`, the round becomes `{n+1, open}`. The starter gave it more work.
3. **Result path.** This step runs whatever the waits are.
   - If the Tendy's result id is not `told`, mail the starter `"<name> finished: <outcome>: <words>"` with key `finishing/<tendy>/result/<id>`. Then keep `told: id` and close the round.
   - If the starter is not live, keep it as told and mail nothing.
4. **A turn the person began** (`begun.kind === "person"`): stop here.
5. **Waiting.** Stop here if any of these holds:
   - `after !== "nothing"` (mail queued, or background work running);
   - `busy(tendy)`: its state is not `idle` (this covers asks, `held`, a turn routing still owes, forks and moving), or it has a listener it set itself (`writtenBy`);
   - one of its children with a part has a round that is not `closed`, or that child's state is not `idle`. For a child on another machine: `shortcut: counted as waiting while its listed state is not idle; upgrade when far listings carry the round.`
6. **Idle path.**
   - Round `open`: mail the Tendy `IDLE_REMINDER` with key `…/<n>/reminder`, then set the round to `reminded`.
   - Round `reminded`: mail the starter `"<name> went idle twice without a result"` with key `…/<n>/idle`, then set the round to `closed`.
   - Round `closed`: nothing.
   - If the starter is not live: close the round and mail nothing.

**How mail is sent.**
- Mail goes through `letters.send(TEND_HAND, to, words, key, ABOUT_NOTHING)`, which dedupes by key (`mail/index.ts:259-300`). The part is kept after the send is answered `done` or `waits`.
- A crash between sending and keeping therefore resends under the same key, which is deduped. A crash before sending loses nothing.
- Sends run outside the `for await` loop, owned by the scope (`ownTask`), as `owing` does at `:53-58`. A far link that answers `waits` never stalls judging.

**Ports.**
```ts
type FinishingOptions = {
  turns: Pick<TurnEvents, "subscribe">
  roster: () => Roster
  busy: (tendy: TendyId) => boolean
  kept: (tendy: TendyId) => Finishing | "none"
  keep: (tendy: TendyId, finishing: Finishing) => Promise<void>
  send: (to: TendyId, words: string, key: string) => Promise<Answer>
  own: OwnTask
  report: Report
}
```

**Wiring and release.**
- In compose, build `finishing` next to `owing` (`compose.ts:651`) and follow it in the same `Promise.all` (`:664`).
- `release.ts` arms on `ended` with `after:"nothing"` and on `background: none` with no turn open. A `background: running` event clears the armed timer. An idle release can then never kill background work.

**Base tools (ruling 3).** `tendy.leaveResult` and `tendy.result` move into the `garden` toolkit, which is already base, as `garden.leaveResult` and `garden.result` (owner question 1).
- Delete the picks in `roles/builder/index.ts:85-86`, `roles/fixer/index.ts:254-255` and `tests/own/roles/upkeep-builder.ts:7`.
- Rename the references with one `sed` pass, including `toolkits/safety-rules/judging.ts:24`, then review the diff.

**Words agents read.**
- `IDLE_REMINDER`: "Your turn ended with no result, and nothing you started is still running. When your work is finished, leave your result with garden.leaveResult: <starter>, who started you, is woken by it."
- `START_SAYS` (`procedures.ts:156`): replace "You are not woken when it finishes: `garden.peers` shows its state and the result it leaves." with "You are woken once when it finishes: by the result it leaves, or by word that it went idle twice without one. So end your turn rather than wait in it; `garden.peers` shows its state meanwhile."
- Glossary result entry (`toolkits/garden/words.ts:35`): "What a Tendy leaves with `garden.leaveResult` when its work is finished: an outcome and a few words. The Tendy that started it is woken by it once; anyone reads it in `garden.peers` and `garden.result`."
- `garden.leaveResult` says: "Leaves your own result, never another Tendy's. The Tendy that started you is woken by it once; others read it in garden.peers and garden.result." The rest stays as today: an outcome of 1 to 40 characters, words up to 4,000, and a new result replaces the old one under a new id.
- Rename the contract test at `packages/tend/src/testing/contract.ts:1408` to "a Tendy leaves a result: the answer names the id Tend gave it, its roster entry carries the whole result, and a peer reads the same". Its assertions stay. The fake host has no turns, so the wake is tested in the daemon.
- Ticket `backlog/asks-and-messages/issues/04-…`:
  - set `Status: done`;
  - replace "What" with "Ruled 7 Dec: a result wakes the Tendy that started it, once; a Tendy that goes idle without one is reminded once, then its starter is told";
  - add `Landed:` when it lands.

**Red tests first.**

`apps/daemon/src/finishing/index.test.ts` uses `fakeTurnEvents`, a hand-built roster and in-memory parts, through `FinishingOptions` only, as `owing/index.test.ts` does. Each test runs in milliseconds.
1. A result followed by a turn end mails the starter once, keyed. A second end with the same id mails nothing.
2. A result is mailed even while `after:"background"` and `busy`.
3. With no result: the first idle mails the reminder to the Tendy, the second mails "went idle twice" to the starter, and the third mails nothing.
4. `after:"queued"`, `after:"background"` or `busy` means the idle path does nothing. Then `background: none` with no turn open judges it.
5. A child whose round is open keeps its starter waiting. Once the child is told, the starter's next end is judged.
6. A grandchild's result mails its own starter only.
7. A Tendy without a part is never mailed.
8. A stopped end closes the round and mails nothing. A later result is still mailed.
9. A turn begun by the person does not count toward the idle path, but its result is mailed.
10. A turn begun by the starter's mail after `closed` opens round n+1 and is reminded again.
11. When the starter is not live, nothing is mailed and the round closes.
12. Boot sweep: an idle Tendy with an untold result is mailed. A send whose part was not kept is resent under the same key and is deduped.
13. A send answered `waits` does not stall judging of other Tendies.
14. Compaction ends are not judged.

Elsewhere:
- **`turns/index.test.ts`:**
  - `ended` carries `begun` from the delivery (person, a Tendy, Tend's hand, the program);
  - `after:"queued"` when the queue is non-empty;
  - the level resets to `none` on exit and that reset is told.
- **`release.test.ts`:** an `ended` with `after:"background"` does not arm; `background: none` arms.
- **`claude-code/index.test.ts`:**
  - a non-empty `background_tasks_changed` gives `running`, ambient included;
  - an empty one gives `none`.
- **`runtime/index.test.ts` / roster:**
  - `garden.start` writes the part;
  - a toolkit start with `"nobody"` writes none;
  - a supervisor start with `"starter"` is refused.
- **`compose.test.ts`:** port the red parts of `/tmp/wake-check/compose-scratch.test.ts`:
  - a `garden.start` child leaves a result, and its starter's conversation starts a turn from the mail;
  - a "beside" start wakes its starter, not the garden head.
- The `tendy` and `garden` tests move with the two tools.

**The check that proves it:** compose test 1 is red on main and green here. `check-types`, `check-deps` and `bun run test` are green, and no test runs over 2 s.

---

## Edits to the other slices

**Slice 3 (committed): replace the reminder.**
- In `toolkits/pr/reviewing.ts`, delete `owedReviews`, `owedTrouble`, `remindOne`, `remindOwed`, `REVIEW_OWED`, `Reminded` and `postedKey`. Only `owedReviews` and `endReviewing` read `postedKey`, so `endReviewing` now checks the Reviewer's result instead.
- The job record becomes `{owner, repo, number}`. `struct` is exact, but slices 3–8 land together, so no stored record carries `reminded`.
- `toolkits/pr/watch.ts`: `Watched` drops `owed`.
- `pr.startReviewer` passes `tells:"starter"`.
- After `pr.review` posts, it runs `tend.leaveResult(verdict, url)` as the Reviewer.
- Delete `reviewing.test.ts` 211 and 215. Red test: a posted review leaves `verdict: url` as the Reviewer's result.
- In the 7 Dec "Decided during the build" list, strike the line about the reminder running on `watching`.

**Slice 5 (step-back): no reminder of its own.**
- The advisor starts with `tend.start({…, tells:"starter"})` as the lead, through step-back's listener.
- It hands back with `garden.leaveResult` (its proposal as the words).
- Step-back's listener reads that result and raises the proposal trouble from it.
- The advisor's own step-back tool, and the part, go. The general rule reminds it (owner question 4).
- Rewrite or delete `step-back/index.test.ts:311`.

**Slice 6 (Upkeep):**
- Upkeep's starts pass `tells:"nobody"`, because the keeper's code reads the results.
- `upkeep-builder` drops its `tendy.leaveResult` pick.

**Slice 7 (review-loop):**
- The loop Reviewer starts through `pr.startReviewer` as the Builder, so the Builder is its starter and is woken by its result.
- The loop's verdict mail and its reminder (tests 438 and 453) are deleted in favour of that wake, unless the loop's listener needs the verdict in code.

**Slice 8 (reviewers):**
- `pull-reviewer` starts through `pr.startReviewer` (`"starter"`), so the lead is woken by its result.
- The checker starts through `pr.read` (`"nobody"`).
- Any other start in the toolkit names `tells` explicitly.

**Slice 9:**
- `owing` is still deleted. `finishing` is the follower that remains.
- Also delete the `following.owes` check in the compose release callback.
- Add `tells` to the `GONE`/SDK 23 notes as a new required `TendyStart` field. Brian's folder repository updates its `tend.start` calls in the same push.

**Slice 10:** the glossary in `backlog/gardens/README.md` gains: "Result: what a Tendy leaves when its work is finished; it wakes the Tendy that started it once."

---

### Decided for slice R (7 Dec, Brian)

- The two base tools move into the `garden` toolkit as `garden.leaveResult` and `garden.result` (owner question 1, option a).
- Turns the person began do not count toward "idle twice".
- Waits the daemon cannot see (a gate lift, a database lease, a peer's reply) are accepted: at most one false reminder and one starter wake per round. A ticket is filed for a toolkit `awaits` declaration, built when it shows up in use.
- The step-back advisor leaves its proposal as its result; its own tool and part go.
- Claude Code's `ScheduleWakeup`, `CronCreate` and `/loop` are not seen as waiting: `shortcut: crons are not seen as waiting; upgrade to a Stop hook when a Tendy is seen using them`.

### Also in the group (7 Dec)

- Security, slice 3: `pr.startReviewer` refuses a pull request from a fork (isCrossRepository), in words saying it is reviewed by hand. The Reviewer's brief carries only `owner/repo#number`, the head commit and the base commit: no title or other text the author writes; the Reviewer reads those with `pr.view`.
- Upkeep, slice 6: its stored records' route (`runsOn`) is read whether or not it carries `credential` (a record written with it made every `upkeep.report` fail: "value.kept[0].latest.facts.runsOn carries an unknown key credential"). Red test first, from a record shaped like that one.
- Build order for the group: R, then 5, 6, 7, 8 (3 and 4 are committed; R edits 3 as written above). The group lands together.

### Decided for slices 7 and 8 (7 Dec, Brian)

- Slice 7 follow-up: an approved review-loop Builder takes the Fixer role again, as before slice 7, so it keeps getting the stock Fixer's letters (checks fail, conflicts) until merge. The loop Builder is still started fresh from its brief (no fork).
- Slice 7 follow-up: a call cancelled because the daemon is stopping answers `unreachable` (try again), never `gone`. Red test first in `packages/tend/src/run.test.ts`, and a review-loop test that a daemon stop mid-check settles nothing.
- Slice 7 follow-up, as built: the loop's `reviewed` listener has the approved Builder take `fixer` by its own `tend.takeRole` before it keeps the verdict. The `ready` listener still runs as that Tendy, so the garden's Fixers carry Review loop (as for step-back and follow-ups); `tests/own/README.md` says to add it. The daemon tells a stop from a person's cancel by its own life signal, passed to `settleTool` as `stopping`.
- Slice 8, Reviewers keeps its pre-post checks: its own reading role `lookout-reviewer`, started through `pr.startReviewer {role}`, posts with `reviewers.post` / `reviewers.hold`, which run every check and then call `pr.review` as the Reviewer. The role also picks `pr.review` (a tool's nested call is admitted against the caller's role); its skill says to post only through `reviewers.post`. Reviewers' own brief words (the closer look for listed authors, the last posted head) reach the Reviewer through `pr.startReviewer`, which takes them as a required input (`more: string`, `""` for none).
- Slice 8, the draft checker stays: `reviewers.unread` / `reviewers.judge` on drafts, a `draft-checker` role with the `checking` skill, started by the Reviewer with `tells: "nobody"`. The Reviewer's `checked` listener posts the result and ends the checker.
- Slice 8: ending a Reviewer ends its checker first, in Reviewers' code.
- Slice 8: `pr.startReviewer` takes a required `once` (a key, or null), so a retried start never gives two Reviewers.
