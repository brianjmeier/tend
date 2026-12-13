ID: PLUG-33
Status: in-review
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: PLUG-32, PLUG-36
Spec: [Toolkits, roles and flows](../flows-spec.md), "Units: one way in, one typed result out"

# The flow lands what it approved

**Why**: The review loop stops at ready for review. Its `ready` listener marks an approved pull request ready once CI is green, then settles (`tests/own/toolkits/review-loop/index.ts:207-243`). Nothing after that merges. In Brian's gardens on 8 and 9 Dec, Gardeners, and listeners they wrote themselves, did the merging, auto-merge, approvals and the next ticket. `pr.ready` refused a pull request with the adr label (`toolkits/pr/gates.ts:66-69`, `draftBlocks` at `:76-77`). The Builder was mailed the refusal (`index.ts:219-225`), and nothing told the person it now waited on them. The `pr` toolkit already holds most of what landing needs. What is missing is the code that uses it.

**What**: Once its Reviewer approves and the pull request is ready, the flow carries it to main by code.

- The flow merges when it may. When `pr.gates` answers `lands` and every merge rule the person set holds at the head, the flow merges with `pr.merge`, by squash, from the head's listener. The head started the holder, so `pr.merge` admits it. No agent calls it. If GitHub answers no, the holder is told in GitHub's words, once a head.
- What the holder owes stays the holder's. A red check, a conflict or changes a person asked for are `pr.owes` debts. They wake the Fixer as now. `pr`'s own clock asks the review bot to review and to resolve its threads, as now. The flow adds no second way to do either.
- What only the person can do raises one ask: merge an ADR, clear a note rule, or release their Draft press. The ask names each reason in the words `pr.gates` gives. Its one option is "I do it". No second ask is raised at that head. The flow never merges past one of these.
- Some things are waits, not asks: a person's approval, CI, a conflict being worked out, or a named gate whose check has not passed. The flow merges once they clear.
- The flow follows a merge queue. Where `pr.merge` answers `queued` (PLUG-36), the record's `pull.state` reads `queued`. If GitHub refuses, the holder is told in GitHub's words, and the one ask is raised for that head.
- Auto-merge stays the person's press (`pr.autoMerge`). The flow never turns it on.
- A pull request on the garden's train waits for the person, as the train says. The flow does not merge it and raises no ask for it.
- The plan says what waits on what. At the start, a ticket names, by key, the tickets it waits on: a required list, empty when it waits on none. A waiting ticket starts no Builder. When the last ticket it waits on lands, its Builder starts, once. If a ticket it waits on closes without landing, the flow raises one ask and starts nothing.
- Every Fixer hearing of approvals is PLUG-35's. How the board draws each change, the waiting ones included, is PLUG-34's. This ticket writes the record it reads.
- **Waits on Brian's word (ruling 5):** the flow takes the name "Build and land". It arrives with this landing step, never before it. Four things change together: the toolkit's name, the name Settings shows for it, the board region (`FLOW_NAME`) and the skill (`from-a-plan-to-builders`). The id `review-loop` stays, because its tools and kept loops are found by it. The ruling still marks the name a lean, so this step is built only once Brian says yes; the rest of the ticket does not wait for it.

Upkeep lands on main without a pull request, with `upkeep.land`, and is not touched here. Whether the Fixer collapses into a Builder (spec ruling 3) is looked at after this lands.

**How**: The work is in the flow's toolkit, `toolkits/review-loop/index.ts`, as PLUG-32 leaves it. The land listener is an extension of PLUG-32's head listener over its records, not a new listener on the Builder.

The listener runs as the head, as every listener of the loop does after PLUG-32. Its calls are admitted through the listener (PLUG-27), so the head picks none of them. `pr.ready` checks no holder. `pr.merge` does: `actRefusal` (`toolkits/pr/holder.ts:272-279`) admits only the person or the recorded holder, and the holder is the Builder, now a Fixer. So `actRefusal` also admits toolkit code acting for the Tendy that started the holder, the rule `tend.changeRole` already uses (`packages/tend/src/tend.ts:536`) and the rule `pr.leave` already keeps for the Tendy whose garden the holder grows in (`holder.ts:255`). An agent's own call that is not the holder's is still refused.

Safety allows a listener's tool call the rules leave to judgment without a reviewer. The only exception is `pr.keepRules` (`toolkits/safety-rules/judging.ts:62-70`), and `pr.merge` stays off that list. The guard is the `approved` gate, which needs a person's approval at the head by default (`landNeedsApproval: true`, `toolkits/pr/rulings.ts:11`). That approval counts only people with a say in the repository, never Tend's own login (`gates.ts:19-25`, `approvedByPerson` at `hands.ts:17`).

The ready look becomes a land look. PLUG-32's listener writes `pull.state` from `pr.view`'s `facts.state` and is its one writer of `merged` and `closed`. To `pull.state` this ticket adds only `queued`, written from `pr.merge`'s enqueue answer. The listener keeps looking while the pull request is ready or queued. It reads `pr.gates` (`reads.ts:75-86`): `lands`, each gate's `why` (`gates.ts:71-74`), and `held`, which holds rules, unmet rules, gates and the person's hold (`standing`, `landing.ts:107-115`).

To merge, it calls `pr.merge` with `how: "squash"` (`tools/landing.ts:53-58`, `landing.ts:432-451`). `pr.merge` already refuses in four cases:
- a gate is unmet;
- a named gate holds it;
- the person's Draft press holds it;
- a merge rule is unmet at the head (`rulesRefusal`, rules judged in `rules.ts:109-118`).

The merge rules are the person's: `after`, `preview`, `testRecord`, `approvals` and `note` (`rules.ts:22-46`), met with `pr.ruleMet`. The flow sets none.

The ask is one `tend.trouble`, keyed by the pull request and its head, shaped like `roundsTrouble` in the loop's `words.ts`. Its reasons are:
- the `notAdr` gate's `why` (`gates.ts:68`);
- `held.held`, the person's Draft press;
- each unmet `note` rule in `held.unmet`.

A named gate, an unmet approval or CI raises none. Raised from the head's listener, the ask stands on the head. The record keeps the head it was raised at as `asked: CommitId | null`, which PLUG-34 reads as `waits on you`.

The merge queue is PLUG-36's: where the base has one, `pr.merge` enqueues at the head and answers `queued`. `pr.autoMerge` stays the person's alone (`landing.ts:508-509`).

The bot and the debts are reused. `pr`'s `watch` listener asks the bot on its clock for every held pull request (`toolkits/pr/watch.ts:16,20-25,34`; `pr.askBot` and `pr.resolveBot` at `tools/landing.ts:77-91`). The Fixer's `owed` listener mails debts and endings (`roles/fixer/index.ts:271`, `tellEnded` at `:190-199`). Neither is copied.

The train is left as it is. A member waits for the person (`Merges = { kind: "waitsForPerson" }`, `toolkits/pr/train.ts:23,154`), so the land listener skips a pull request that `pr.train` lists. Plan waits do not use train edges. A waiting ticket has no pull request until the one it waits on has landed, and the train takes only open pull requests (`train.ts:153`).

Waits between tickets: `review-loop.start` also takes `waitsOn`, a required list of other keys in the same plan, `{ type: "array", items: "string" }` as `pr.mergeRules` takes its rules. An unknown key, or a loop of waits, is refused in words. The flow's store keeps a waiting ticket with its brief and keys. When the land listener sees a pull request merged, it starts each ticket whose last wait that was, through the same `build.assign` call `start` makes (PLUG-32), so name, telling and once are the same and a second look starts none. When one closes unmerged, it raises one ask and starts nothing.

**How it is proved**: Plain bun tests on the fake garden (`tend/testing`), with the GitHub fixtures answering HTTP and GraphQL as `toolkits/pr/landing.test.ts` does. The clock comes from the garden's world. Each test takes under 2 s. The flow's tests are in `toolkits/review-loop/index.test.ts`.

1. The gates land and the rules hold. Exactly one `PUT .../merge` goes out, from the head's listener, with `merge_method: squash` and the head's sha. The look after the merge sends nothing, and the record's `pull.state` reads `merged`.
2. Not yet: an unmet `approvals: 2` rule, CI still running, a conflict, or a named gate whose check has not passed. No merge is sent and no ask is raised. Once the gate's check passes, the next look merges.
3. Only the person: an adr label, a note rule, or the person's Draft press. No merge is sent, and one ask names the reason. A second look at the same head raises none, and a new head raises one. Once the person clears the note, the next look merges.
4. A base that merges through a queue: `pr.merge` answers `queued`, `pull.state` reads `queued`, and `merged` once GitHub merges it. When GitHub refuses the queue, the holder is told once in GitHub's words and one ask is raised.
5. GitHub answers no to a plain merge: the holder is told once per head, in GitHub's words.
6. A pull request on the garden's train: no merge is sent and no ask is raised.
7. Ticket B waits on A. B's Builder is not started. When A's pull request merges, B's Builder starts through `build.assign`, and a second look starts none. At start, these are refused in words: an unknown key, A and B waiting on each other, and a start with no `waitsOn`. When A closes unmerged, one ask is raised and B is not started.
8. In `toolkits/pr/landing.test.ts`: the listener of the Tendy that started the holder merges. A Tendy other than the holder, calling on its own, is still refused `pr.merge`.
9. Once Brian says yes to the name: the toolkit, the board region and the skill all read "Build and land".

## Comments

- 2026-12-09: filed from the flows spec's units section (Brian: "Take the leans").
- 2026-12-09: rebuilt on PLUG-32's shape: paths under `toolkits/review-loop/`, the land listener runs as the head and `pr.merge` admits the holder's starter, `pull.state` gains only `queued`, waiting tickets start through `build.assign`, the board's steps move to PLUG-34, and the name waits on Brian's word (ruling 5).
- 2026-12-09: PLUG-35 (a Fixer told of approvals) and PLUG-36 (`pr.merge` and the merge queue) split out so each slice lands on its own.
- 2026-12-09: PLUG-35 taken off Blocked by: landing reads no Fixer's mail, so this lands without it.
- 2026-12-09: built; the land step is the end of the head's look, not a listener of its own, and runs only for an approved, untaken loop once CI is green (readying moved into it, so the old `ready` step is gone). `pr.merge` now answers a GitHub "no" as `denied`, its words starting "GitHub answered no: " and then GitHub's own (a status fault now carries GitHub's message); the flow tells and asks only on that answer, read with `githubSaidNo`, and treats `pr.merge`'s own refusals as a wait. `pr.merge`'s admission of the starter's listener lives in `actRefusal`, so it covers `pr.close` too. The record keeps the asked head as `askedAt` and the told head as `toldAt`. A waiting ticket is a `wait/<head>/<key>` record until its tickets merge. The board's "waits on you" stays with PLUG-34; only the "in the merge queue" step was added. Proof 9, the "Build and land" name, still waits on Brian's word.
- 2026-12-09: review fixes: a pull request GitHub takes out of the merge queue reads `open` again (from `facts.queuePosition`) and the next look joins the queue again; a ticket's state outlives its Fixer as a `ticket/<head>/<key>` record, settled by `pr.view` while a wait names it, so a waiting ticket still starts; the look runs while only waits stand. Lean for Brian to confirm: a blank Draft press after the flow readied the pull request at that head is not undone; it raises the one ask instead (`BACK_TO_DRAFT`), as the ticket counts the person's Draft press as theirs to clear.
- 2026-12-09: second review fixes: once GitHub answers no to a merge or to the queue at a head, the look sends no merge again at that head (`toldAt` holds it, as `askedAt` holds the ask); it retries only at a new head, and the holder's letter says so. A waited-on ticket whose Builder ends before it opens a pull request is kept as ended, so the ticket waiting raises the one waits-on-closed ask, which says the Builder ended, and starts nothing.
- 2026-12-13: an approved pull request whose Builder ended is not merged by the look. Once CI is green and GitHub knows whether it merges, one ask a head names everything that holds it: each unmet gate's `why` (a person's approval, a conflict, a change request, a stacked base, the adr label), each block, a draft, and GitHub's last no at that head. Nobody else will clear these now. While a Tendy tends it (`pr.tender`), no ask is raised and a standing one is closed. A head that moves after the approval raises one ask at the new head, saying nobody reviews or merges it; once answered, the board reads it stopped. **For Brian to rule:** the ask's "I merge it" sends the person to GitHub, because a `tend.trouble` pick cannot be read by code. `tend.offer` can be (`toolkits/databases/index.ts` offers Release/Keep): its yes could call a `review-loop.merge` that runs the merge as the person, which is the lean's main path. Lean: keep the ask until that is ruled on. Also open: adopting a Tendy that takes the pull request after its Builder ended into the loop, so its pushes are reviewed and landed. Today the loop leaves that pull request to the Tendy.
- 2026-12-13: Merge it on that ask now calls `review-loop.merge`, which merges through `pr.merge`. **For Brian to rule:** who a pick on another toolkit's ask acts as in `pr`. What holds now (`toolkits/pr/acting.ts`): a pick on pr's own ask acts as the person; a pick on any other toolkit's ask acts as the Tendy it was offered by, never as the person, so it gets none of the person's powers. That Tendy may do what its own agent may, and may also merge or close a pull request nobody tends that pr keeps in its own garden (`toolkits/pr/tender.ts`, tested in `toolkits/pr/landing.test.ts`). Core's `asItsTendy` refuses such a pick instead, for comments and board acts. The lean above was "as the person". Running it as the head keeps a toolkit from giving its own options the person's word, but the merge is then recorded as the head's, not the person's. The options to rule on: (a) as the person, as pr's own ask does; (b) as the raising head, as now; (c) refused, as core's `asItsTendy` does, which leaves Merge it with nothing to act. Whichever is ruled, `actingOf` and core's `itsHand` should give one answer from one place. Today's lean reaches every pr act that reads `actingOf` (merge, close, train edits through `actingHand`/`speaksFor`, the hand `handOfActing` records), and it merges or closes a pull request kept in the head's garden even when the person left it alone as its Builder ended; only merge and close are tested.
- 2026-12-13: `pr.merge` takes the head it merges and refuses once GitHub shows another, so Merge it merges only the head the person was asked about, never a push that lands between the loop's read and the merge. **Open, for Brian to rule:** once its rounds are used up, the loop's ask offers only Wait for me, and the work is held for good: later hand-ins are kept without review, and no tool lets the person approve it, give it one more round, or drop it. Options: a One more round pick backed by a tool that raises the rounds for this loop and assigns a Reviewer; a Drop it pick that closes the pull request; or leave it held, as now.
