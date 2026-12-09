ID: PLUG-30
Status: in-review
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: none
Spec: [Toolkits, roles and flows](../flows-spec.md), "Units: one way in, one typed result out"

# A Builder takes its work by assign and leaves a typed hand-in

**Why**: Today a Builder's result is a free label with free words. The shipped Builder's skill sets the outcome `done` and puts the link and the head in prose (`roles/builder/index.ts:3`). `garden.leaveResult` takes any label of 1 to 40 characters (`toolkits/garden/index.ts:111-116`, checked in `resultRefusal`, `packages/tend/src/tend.ts`). Code that follows a Builder branches on that label. Follow-ups counts a Builder's tickets as fixed only when its outcome is the word `done` (`tests/own/toolkits/follow-ups/index.ts:128`). The `pr` holder still reads a pull request link out of a result's words with a regex, for Tendies from before `pr` kept holder records (`toolkits/pr/holder.ts:18,47-60`). The Builder also opens its own pull request and knows no other way out, so a flow that needs a different edge has to write a second Builder. Brian's review loop did this. `loop-builder` exists only to call `review-loop.handIn`. It drifted from the shipped Builder: it lacked `pr.attach`, so a brief that named `pr.attach` was refused. Its hand-in started a Reviewer with `once: null` inside a 60 s call (`tests/own/toolkits/review-loop/index.ts:146`), so each retry made another Reviewer. Only a soft nudge asks for a result. Finishing reminds an idle Tendy once and then tells its starter, but only for a start with `tells: "starter"` (`apps/daemon/src/finishing/index.ts:27-28,62-67`, `apps/daemon/src/tendies/index.ts:908`). The trouble the old owing raised went with handing (`7f6db89306`). Brian, 9 Dec: "If you have a builder, then you should have a way to tell it what to build … keep the roles generic so they can fit in many workflows and many situations, and only the seam that connects them changes per situation, per flow."

**What**: A new unit toolkit, `build`, is the Builder's one way in and its one way out. It has the same shape as the Reviewer's unit (PLUG-31): one assign, one typed result, a `then` that receives the result, and a read of the kept result.

- **In.** `build.assign { key, role, work, then }`.
  - `key` names the work. `role` is a role that picks `build.handIn` and `build.stop` and works in a worktree.
  - `work` is `{ kind: "brief", brief }` or `{ kind: "findings", findings: [{ path, line, body }] }`. The repository is the garden's, and the base is that repository's default branch, as a start's worktree has today. Another base is not here, so neither is a field for it.
  - `then` names the tool that receives the hand-in, or null.
  - When no live Builder holds the key, a brief starts one. A findings assign wakes the kept Builder with the findings on its change and opens a new round. A findings assign for a key whose Builder has ended is refused in words.
  - The same key and brief again start nothing and answer the same Builder, whoever calls.
  - It is called by a seam's code or by the person. No role picks it, so a Tendy's own call is refused as unpicked. A seam reaches it through its own outer call (PLUG-27). Its first caller is the review loop (PLUG-32).
  - A Builder started by `garden.start` counts as a first assignment under its own id as the key, with its start brief as the work and `then: null`. Nothing is added to a start (`brief` is already required, `packages/protocol/src/procedures.ts:150`).
- **Out.** The Builder itself calls `build.handIn { branch, head, summary }` or `build.stop { why }`, in its own call. Any other shape is refused in words that name both calls. `branch` must be the branch the Builder's worktree holds.
- **Retried results.** A result identical to the kept one for the same round is answered with the kept result, and `then` or the default does not run again. A different result after the round's result was received opens the next round, so a Builder answering findings that reached it by letter hands in again; one while the first is still being received is refused in words. A refusal from `then` keeps nothing, and the Builder hands in again (gap answer 17).
- **Then.** `build` hands the result, inside the Builder's call, to `then` as `{ key, round, result }`. The result is kept only once `then` answers done, and the Builder's call answers with `then`'s words. With `then: null` the default receives it: `pr.handedIn`, a new tool the `pr` toolkit ships. It checks the head is the branch's tip on the remote, finds an open pull request from the branch, and opens a draft into the base when there is none. It runs inside the Builder's call, so the Builder holds that pull request. Its words name the pull request, so the Builder can still ask for review itself (gap answer 21) and attach. A plain `garden.start` Builder still ends with a draft pull request (gap answer 17). A flow that wants no pull request names its own receiver (Upkeep can later). With `pr` not enabled in the garden, `then: null` only keeps the result.
- **Owed.** A Builder owes `build.handIn` or `build.stop` for each round. A turn that ends with nothing pending and no result for the round reminds the Builder once, in words that name both calls. The next such turn tells its starter. If nobody started it to be told, that turn raises trouble for the person instead. A result closes the round and wakes the starter once, as a result does today. The roster shows where each Tendy's round stands, so code reads a missed round without a second clock.
- **Read.** `build.handedIn { of }` answers a Builder's last result, typed: `{ kind: "handedIn", round, branch, head, summary }`, `{ kind: "stopped", round, why }`, or null before the first. It is kept after the Builder ends. Follow-ups reads it and never reads a label or words.
- **The shipped Builder stops opening pull requests.** It loses `pr.open`. Its skills drop "Open it with `pr.open`" and "leave … the outcome `done`", and say instead to hand in with `build.handIn` or stop with `build.stop`. `garden.leaveResult` refuses a Tendy that owes a unit's result, naming the calls that leave it. The free label stays for roles that have no unit yet (Reviewer, Fixer, Gardener) until their own tickets.

Not here: the Reviewer unit; the review loop's rewrite (`loop-builder` and `review-loop.handIn` go in PLUG-32, ruling 4); starting a Builder on a base other than the default branch; a surface for the person to assign a later round.

**How**:
- `toolkits/build/index.ts` holds `assign`, `handIn`, `stop` and `handedIn`. It imports nothing from `toolkits/pr` or `toolkits/github`: it names the one tool `pr.handedIn` as its default receiver and calls it with `tend.call`. Its store keeps, per key, the Builder, the number of starts, the round, `then` and the last typed result. Its `ended` hook leaves them in place, because follow-ups reads Builders that have ended.
- Starting: `assign` claims the key in one `tend.store.update`, as PLUG-31's `review.assign` does. With no live Builder it starts `role` with parent the caller's Tendy, named from the key, `once: "<key>#<n>"`, `tells: "nobody"`, and the brief as the start's brief. A retry by the same caller waits for the start under way (`startOnce`, `apps/daemon/src/runtime/index.ts:338-357`). A new number is needed after an end, because an ended Tendy's key starts nothing more (`packages/tend/src/once.ts:34`).
- Checks in `handIn`: the branch must equal the branch `tend.worktree()` answers (`packages/tend/src/tend.ts:130,223`), the head must parse as a commit, and the summary must not be empty. Whether the head is on the remote is the receiver's check, because it is the receiver that reads the remote.
- `pr.handedIn` (in `toolkits/pr/`, picked by no role):
  - It refuses a caller that is not a Builder `build` is calling for.
  - The repository comes from the worktree's remote (`repositoryIn`, `toolkits/pr/reads.ts:53-56`).
  - The base comes from a new read of the repository's `defaultBranchRef`. Today that field is read only inside one pull request's facts (`toolkits/github/facts.ts:19`, `toolkits/github/pulls.ts:140`).
  - The head must be the remote branch's tip. It is read the way `pr.open`'s look reads a branch (`toolkits/pr/open.ts:11-19,57-68`), with `target { oid }` added to the branch's ref.
  - It calls `pr.find` by head (`toolkits/pr/tools/reads.ts:32-39`). If no pull request is open, it calls `pr.open` with the summary's first line as the title and the whole summary as the body (`toolkits/pr/tools/writes.ts:12-17`).
  - `pr.open` opens drafts only and records its caller as the holder (`toolkits/pr/open.ts:85,91`). Called inside the Builder's call, it is admitted through that call (PLUG-27), so the holder is the Builder.
- The last-result slot: `handIn` and `stop` write it with `tend.leaveResult` from inside the call, after `then` answered done, as `pr.review` already does for the Reviewer (`toolkits/pr/reviewing.ts:150`). The outcome is `handed in` or `stopped`, and the words are the summary or the why. This slot is what `garden.peers`, the board and the archive show, and what wakes the starter (`apps/daemon/src/finishing/index.ts:55-60`).
- The declaration:
  - `ToolkitDeclaration` gains a required `results: readonly string[]` that names the tools leaving a unit's result, `[]` for none (`packages/tend/src/toolkit.ts:83-96`). `defineToolkit` checks each entry names one of its own tools, as `withTools` is checked (`toolkit.ts:111-116`).
  - Every toolkit in `toolkits/`, `tests/own` and the test fixtures declares `results: []`, except `build` here, which declares `results: ["handIn", "stop"]`, and `review` in PLUG-31, which declares `results: ["post"]`.
  - The signature pins names, not shapes (PLUG-09), so `SDK_INTERFACE` (`packages/tend/src/version.ts:1`) goes from 23 to 24 by hand. Brian's folder needs `results: []` on each toolkit before it loads again. The landing note says so.
- The refusal: `Host.leaveResult` in both hosts (`apps/daemon/src/runtime/index.ts:495`, `packages/tend/src/testing/garden.ts:1185`) refuses a Tendy whose role holds a toolkit with results, unless the call runs in that toolkit's own code. `tend.toolkit` (`Opening.toolkit`, `tend.ts:325`) is set to the tool's toolkit for a tool body (`runtime/index.ts:296`). The refusal words come from one exported helper, so both hosts agree, and a contract-suite case proves it.
- Owing reuses finishing rather than bringing back the deleted owing. It is the one owing mechanism: PLUG-31 and PLUG-32 build none of their own. Today finishing gets a part only for a start with `tells: "starter"` (`apps/daemon/src/tendies/index.ts:908`, `firstRound` in `apps/daemon/src/tendies/finishing.ts:21`), and its reminder names `garden.leaveResult` (`apps/daemon/src/finishing/index.ts:27-28`). The changes:
  - A Tendy whose role holds a toolkit with results gets a part whatever its `tells`. `Finishing.starter` becomes nullable in the type and its codec (`tendies/finishing.ts:9,12`), and is null for `tells: "nobody"`.
  - The reminder names the declared result calls.
  - `idlePath` (`finishing/index.ts:62-67`) reminds even with no starter. Today it closes the round silently (`:64`). On the second miss with no starter, it raises the trouble the old owing raised (`owedTrouble` in `7f6db89306^:packages/tend/src/owing.ts`), through a new `raise` port on `FinishingOptions`, as the old `OwingOptions` had.
  - `Round.state` (`tendies/finishing.ts:5`) gains `missed`, written on the second miss in place of `closed`. `RosterEntry` (`packages/tend/src/ports.ts:15-27`) gains `owing: "nothing" | "open" | "reminded" | "missed"`, read from the part, in both hosts.
  - A seam's assign reopens the round through a new `tend.assign(to, words)`. It mails and reopens in one act, so the letter and the round cannot drift apart. It is a Host method in both hosts and is refused outside a toolkit's own code. Finishing's `reopened` (`finishing/index.ts:74-78`) today reopens only on a turn begun by the starter. It learns this assigned occasion.
  - A turn that ends while waiting counts for nothing, as `waiting` already decides (`finishing/index.ts:69-72`).
- Readers:
  - The holder's words path goes: `heldByWordsBeforeRecords`, `fromBeforeRecords`, `PULL_LINK` and `BEFORE_RECORDS` (`toolkits/pr/holder.ts:18,20,47-60`). `heldAmong` answers only the records. The record `pr.open` keeps inside the Builder's call is the one way a pull request is held.
  - Follow-ups' `fixedBy` (`tests/own/toolkits/follow-ups/index.ts:128`) becomes async. It reads `build.handedIn` and counts a hand-in as fixed and a stop as not.
- The Builder role:
  - `roles/builder/index.ts:3,7,29` lose the `pr.open` and `garden.leaveResult` lines and name `build.handIn` and `build.stop` instead.
  - The descriptions at `:109-110` ("finished as a draft pull request", "ends only when your pull request is open as a draft") say the work ends with a hand-in once the change is pushed.
  - The picks lose `pr.open` (`:44`) and gain `build.handIn` and `build.stop`.
- The glossary's `result` word (`toolkits/garden/words.ts:39`) says a unit's own call leaves a result too.
- `shortcut: a Tendy from before pr kept holder records, whose link sits only in its words, is no longer read as holding that pull request; it is taken with pr.take.`

**How it is proved**: Plain bun tests, each under 2 s, with IO injected.
- `toolkits/build/index.test.ts`, on the fake garden (`garden` from `tend/testing`) with the github fixtures (`toolkits/github/fixtures.ts`), as the review loop's tests use them:
  - A Builder started by `garden.start` hands in, and a draft pull request opens from its branch into the default branch, held by the Builder. The hand-in's answer names it.
  - `build.assign` with a brief, called from a seam fixture's code, starts one Builder in the named role under the caller, telling nobody. The same key twice, and twice at once, start one.
  - A findings assign to a live Builder mails it once and reopens its round, and starts nothing. A findings assign for an ended Builder is refused in words.
  - `build.assign` from a Tendy's own turn is refused as not picked.
  - A named `then` receives `{ key, round, result }` inside the Builder's call, and no pull request opens. A refusal from it reaches the Builder and keeps nothing.
  - The same hand-in twice opens one pull request, runs `then` once and answers the same result. A different hand-in for that round is refused in words.
  - A branch its worktree does not hold and an empty summary are each refused in words.
  - `build.stop` leaves `stopped` and opens nothing.
  - `build.handedIn` answers the typed result, with its round, after the Builder ends.
  - `garden.leaveResult` from a Builder is refused with words naming `build.handIn` and `build.stop`. From a Gardener it leaves a result as it does now.
- `toolkits/pr/handed-in.test.ts`: a head that is not the remote branch's tip is refused; a branch with an open pull request opens nothing; when `pr.open` refuses, the refusal reaches the Builder's call and no result is kept, and the next hand-in opens it.
- `packages/tend/src/testing/contract.ts`, on both hosts: the leave-result refusal and `tend.assign` (refused from a Tendy's own call, mailed and reopened from a toolkit's code).
- `packages/tend/src/toolkit.test.ts`: `defineToolkit` without `results`, or with one that names no tool of its own, is refused in words.
- `apps/daemon/src/finishing/index.test.ts`:
  - A Builder started with `tells: "nobody"` whose turn ends idle with no result is reminded with words naming both calls. On the next such turn, trouble is raised, and the roster reads `owing: "missed"`.
  - With `tells: "starter"`, the starter is told instead.
  - A hand-in closes the round and wakes the starter once.
  - An assign reopens the round.
  - A turn that ends while waiting on a child counts nothing.
- `toolkits/pr/holder.test.ts`: a Tendy from before records whose result words hold a link holds nothing. A pull request opened by a hand-in is held by its Builder through the record.
- Follow-ups: the tickets of a Builder that handed in are fixed, and the tickets of one that stopped go back into the queue.
- `roles/builder/index.test.ts`: the role does not pick `pr.open`, and its skills name neither `pr.open` nor `garden.leaveResult`.
- `toolkits/garden/words.test.ts`: the `result` word's new text.

## Comments

- 2026-12-09: filed from the flows spec's units section (Brian: "Take the leans").
- 2026-12-09: aligned with PLUG-31 to PLUG-34: `build.assign` has `review.assign`'s shape and starts the Builder; the default moves behind `then` into `pr.handedIn`; finishing is the one owing mechanism, and the roster shows a missed round.
- 2026-12-09: built; differs: the pr holder is now `toolkits/pr/tender.ts` (`pr.tended`), so its words path left there; `SDK_INTERFACE` goes 28 to 29 (Host, RosterEntry, Tend, Toolkit, ToolkitDeclaration); `pr.handedIn` refuses any caller but a Tendy and is picked by no role, since admission cannot tell that `build` is the outer call; it opens through `open` inside its own body rather than a second `tend.call("pr.open")`; a far roster entry reads `owing: "nothing"`; the fake garden's owing is tracked by assign and result only, not by turns; the relay walk ends with `build.stop`; the two daemon tests of `pr.open` through the shipped Builder moved to the loop's Builder, which still picks it until PLUG-32, and the orphan-look test opens as a Builder given `pr.open` on top, since what it proves is the orphan, not the opening; two same-key assigns from different callers at once are not proved to start one.
- 2026-12-09: landing note: SDK 29 makes `results` required in `defineToolkit`, so every toolkit in the person's own folder, the review loop's included, needs `results: []` before it loads on SDK 29.
- 2026-12-09: after review: a Builder's next result opens build's next round when finishing has reopened its round (the roster's `owing` is not `nothing`) or when it hands in a new head, so findings by letter can be handed in again; a hand-in claims its round in one store update before anything receives it, so a retry while the first still runs is told it is being received; the words limit is checked before anything receives a result; the garden result is left before build keeps the result, and a refusal there keeps nothing; the default receiver counts as absent only on the words `noToolWords("pr.handedIn")`, which both hosts now share; the contract does not read `owing` after `tend.assign`, because the daemon host's reopening lives in finishing, which its bench does not run, and `finishing/index.test.ts` proves it.
- 2026-12-09: after the second review: a Tendy owes a unit's result only for the result calls it holds, so a role that picks only `build.handedIn` owes nothing; an assign always opens finishing's next round, so its reminder is not taken for the last round's by mail's keyed send; a different hand-in once a round's result was received opens the next round, whoever sent the findings and with no owing read; keeping a result never moves build's round back behind findings assigned while it was received; `build.handedIn` reads the last result kept per Builder, so a key restarted under a new Builder does not hide the first one's; `pr.handedIn` answers with no pull request for a worktree whose remote is not on GitHub, and `build` counts its receiver absent on the refusal kind `unknown`, not on words, so `noToolWords` left the SDK.
