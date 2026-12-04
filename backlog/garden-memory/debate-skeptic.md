# Skeptic: attacks on the memory/guardians draft

Paths are relative to the worktree `wt/memory`.

## The two findings that change the design

**A. `memory.now` duplicates a concept the tree already has.** `tendy.standing` is "where your own work stands, one line of at most 80 characters, replaces the last" (toolkits/tendy/index.ts:27-31, protocol/src/tendies.ts:109, glossary words.ts:26-27). `pr.progress` sets it too (toolkits/pr/progress.ts:65). The rules say "No extra concept without a need." The real gap is that toolkit code cannot read a standing, because RosterEntry has no such field (packages/tend/src/ports.ts:15-27). The fix is to change that module and put `standing` on the roster.

**B. The watcher cannot read what it scores.** Its code can call `memory.recall` only through `tend.call`, and recall answers a focus-budgeted view ranked by distance from the watcher's own garden. `tend.onMachine` refuses any tool that is not the caller's own toolkit (packages/tend/src/tend.ts:465-466), so guardians cannot call `memory.readHere`. Past the nearest ~12, recall drops `touches`, which are exactly what the scoring needs. Choosing a guardian is a global query by code. Focus is a reading aid for agents. The draft runs both through one tool and gets neither right.

## D1: where memory lives

Per host is right, as in values and ruling 4. The draft then breaks it twice.
- **Rising on end needs a write across machines.** In values, `readHere` only reads, and `ended` only removes (toolkits/values/index.ts, its `ended`). Ruling 13 says that while the link is down, a change waits like mail. The draft gives no outbox, so if the parent is on the other machine when the link is down, its history is lost silently.
- **"Home reaches all" turns every recall near Home into a read of every machine, every garden.** Values reads only up the chain.

*Instead:* reads go up the chain, as in values, plus the caller's own subtree. Nothing is written across machines.

## D2: distance

"Up and down equal" is a guess the ask does not support. The owner said: own garden, "then one level up". Those at the same level see "the shared information between them", meaning what is kept in their common parent, not each other's private gardens. With plain tree distance, a sibling's own garden sits at 2, level with the grandparent. Tend already defines reach as `peersOf`: the same parent plus your own subtree (ports.ts:132-138).

*Instead:* ring n is n steps up the chain. Your own subtree follows the whole chain, or is read only when asked. Ties go by recency. Under this rule Home sees everything below it because it has no chain, which matches the ask.

## D3: "more in context"

The draft relies on agents calling `recall`, and they forget to read just as they forget to write. The fyi on every near `beside` keep is noise: with 8 siblings, each keep queues 7 fyis that are read at the head of their next turns. The owner's rules say "Calm is part of control" and "board over chat".

*Instead:* code places the near rings (own garden and one up, capped) where the Tendy reads them when it starts. `recall` covers the rest. No fyi. No board component in v1.

## D4: the snapshot

If agents write it, it is stale and forgotten, which is what the owner's "dumb model could mess up … tools that abstract that" rule warns against. "Who works on which paths" can be derived by code from things already in the tree:
- `RosterEntry.worktree`
- `state`
- that worktree's branch diffed against origin/main, read on the Tendy's machine through a read-only leg
- the standing (from A) as its words

*Instead:* code derives it, and agents write nothing for it.

## D5: history bound, rising

- **200 kept per garden, dropping the oldest, plus rising makes Home a funnel.** Every ended garden's history competes for Home's 200 slots and evicts Home's own keeps. A memory about project X's internals also rises to where it is "near" unrelated gardens, so focus degrades over time.
- **Each `update` rewrites one JSON key per garden.** At 200 × ~2.1 KB, that is about 400 KB rewritten per keep.
- **"`now` becomes `kept` on end" duplicates archived results.** `tend.archived()` already keeps each ended Tendy's parent and result (tend.ts:145, ports.ts:31-40).

*Instead:* no rise. On end, remove `inside`, as values does. `beside` already lives in the parent. Ended work is read from `archived()` results. Lower the bound (for example 50 kept, at most 1,000 characters each) and refuse when full, as values does at VALUES_AT_MOST. A full garden is something the person sees and prunes; a silent window loses history unseen.

## D6: the handoff

- **(i) Carried.** Code cannot tell whether a candidate carries the tools. `tend.holds` answers only parts this toolkit handed (apps/daemon/src/runtime/index.ts:568). So scoring can pick a Builder whose role lacks `guardians.work`, and Tend's letter then names tools it does not have. That is a dead end, which the "never a dead end" rule forbids.
- **(iii) Changing the core rule.** This is off limits. Moving a started Reviewer into the guardian's garden is refused too (protocol/src/garden-tree.ts:40,44).
- **Posting through the guardian's own `pr.review`.** This would bypass the authors' hold, reviewers' "closer look". So the post must go through the guardians toolkit.

*Instead:* v1 uses **(ii) `base: true`**, following the upkeep precedent (tests/own/toolkits/upkeep/index.ts:139). There are two tools, `guardians.work` and `guardians.post`, and each refuses anyone without an open assignment. Raise (i) later together with an SDK read of "does this Tendy hold call X".

## D7: new toolkit vs rewrite

He asked for a "reimagining of the reviewers' garden", not a second watcher. Two listeners on one repository review twice. The rules say to port whole, leaving nothing behind. Reviewers' features would be lost otherwise: held approvals, the authors list, Auto Review, once-keys, the board columns.

*Instead:* rewrite `reviewers` in place. Add one step before "start a Reviewer here", and keep everything else.

## D8: taking it itself

Start a Reviewer inside the watcher's garden, as reviewers does today (index.ts:255). The head takes no turn, because gardeners are frontends.

## D9: scoring

The draft's scoring is over-built and will pick the wrong guardian:
- `touches` are free strings ("paths, areas, links") with no repository. `src/index.ts` in two repositories counts as an overlap.
- Files that change in nearly every change (`package.json`, `bun.lock`, `backlog/README.md`) overlap with everyone.
- History weight 0.5 with age decay, normalisation and thresholds are tuning without data.
- The tie-break "distance from the watcher" measures nothing about expertise.
- Candidates "with kept memories that touch the paths" are mostly long-lived heads, which are frontends.

*Instead:*
- **Candidates:** live, not helpers, same repository, holding a worktree.
- **Score:** the number of PR paths among the candidate branch's changed paths. Exclude paths that more than half of all live branches touch.
- **Threshold and ties:** one shared path is enough. Ties go to the most shared, then the oldest branch.
- **History:** none in v1.

## Failure modes the draft leaves open

- **Interrupting a busy guardian.** The chosen guardian is by construction busy on those paths. A mail wakes it mid-build. `pass` is a model choosing a verb, which the rules forbid. The 2-hour timeout and "take" are undefined.
  *Instead:* code picks only a candidate whose `state` is `idle` or `waits`. Otherwise the watcher takes the PR here. If the guardian's next turn ends without a post, the watcher takes it here at the next look. No `pass`, no timer.
- **Races.** Mail carries no once-key. A restart, or two looks, mail twice. A new head can pick a second guardian while the first is still reviewing.
  *Instead:* claim `guard:<pr>#<round>` in one `Store.update` before mailing, as upkeep does. The PR stays with its guardian until the PR closes or the guardian ends.
- **D10, who writes history about reviews.** Routing state belongs in the toolkit's store, not in an agent's memory (owner rule). Reviewers already keeps the posted head and the verdict.
  *Instead:* the watcher's store keeps "#12 → guardian, verdict". A guardian keeps its own lesson with `memory.keep` if it wants to.
- **Literal unions and defaults.** `about: ""` to clear is an in-band sentinel. `beside` for Home has no garden. `touches` mixes three kinds in one `string[]`.

## The smallest first version

**`toolkits/memory`**
- Ships `keep({ where, about, words })`, `recall({ about })` and `forget`.
- Reads the up chain plus your own subtree, nearest first.
- Reads other machines only through a read-only leg.
- Is bounded with refusals.

**Leave out of v1:** `now`, `touches`, rising, fyi, `memory.near` and `memory.desk`, and history-based scoring.

**Core:** one change, putting `standing` on RosterEntry.

**Reviewers, rewritten in place, with one step added**
- Code-derived path overlap with idle Tendies working in the same repository.
- A claimed handoff to `base: true` `guardians.work` and `guardians.post`, with the authors' hold applied.
- Otherwise the Reviewer starts here, as today.
