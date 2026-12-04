# Advocate: garden memory and guardians

## Facts checked in the code (some of the draft's assumptions do not hold)

- **A guardian's own tool cannot post a review through `pr`.** `mayReview` (toolkits/pr/reviewing.ts:133) passes only the person, `madeBy.kind === "handed"`, or a `pr.startReviewer` key. A carried or base `guardians.post` runs with `madeBy: caller`, so `pr.review` refuses it. Options (i) and (ii) in the draft would need a second GitHub review path, and "Merges and reviews are gated by code" rules that out.
- **A carried toolkit gives its holder all of its tools, and every one of its listeners runs as the holder.** See holding.ts:62-67, listeners/index.ts:91, and the "Carry" entry in the glossary. That makes a listener the only code that can act *as the guardian*.
- **Mail and fyi sent from toolkit code reach any Tendy, on any machine.** runtime/index.ts:596-597 and mail/index.ts:274 refuse only supervisors.
- **A user toolkit can be base.** upkeep/index.ts:139 is, and its base listener gates on role (fill.ts:41).
- **A listener cannot fork a conversation.** `STARTED_FROM_ITS_TENDY` (tend.ts:303/417) blocks it.
- **Starting a Reviewer inside a Builder's garden still gives it the right repository.** The repository setting is inherited down the chain (settings/tend.ts:241).
- **`tendy.standing` already exists** (toolkits/tendy/index.ts:27). Every Tendy already writes a one-line "where my work stands".
- `toolkits/memory/focus.ts` is already in the worktree and implements D2's distance correctly.

## D1, where memory lives: on the machine of the Tendy that wrote it

Rulings 4 and 9 support the draft's lean ("what belongs to a Tendy lives on its machine", "one memory per daemon"), but the draft keys storage by the garden's host. Key it by the writer's machine instead, and label each memory with its garden. Memory differs from values in that Home "sees it all", so a read already has to reach every linked machine. There are at most two (Mac and devbox), each asked through `memory.readHere` with values' 25 s limit; any machine that does not answer is listed as unread, with why.

The gain shows up in rising on end (D5). It becomes a local relabel of the garden field. Nothing is ever written across the link, so the draft's open question about where risen memories go when the parent is on the other machine disappears.

## D2, distance: plain tree distance, as the draft leans

The owner said "not a permission requirement … a focus requirement". Plain up-plus-down steps give exactly his order: own garden 0, parent 1, peers 2, and Home reaching everything. `focus.ts` already does this. Break ties by recency only. Weighting up against down is a constant nobody asked for, and the rule is "No extra concept without a need".

## D3, "more in context": recall budget and the board in v1, then one batched fyi

The recall budget is what makes near memories easier to get to: the nearest about 12 in full, then `about` lines grouped by distance. The board source shows the same thing to the person ("Board over chat").

For the literal "more in context", add a later step: memory's base listener sends at most one fyi per look, holding only the `about` lines new at distance ≤ 1, and withdraws (`unfyi`) an unread earlier one. An fyi to every peer on every keep, as the draft has it, goes against "Calm is part of control".

## D4, snapshot: derive it with code and drop `memory.now`

"If code can decide it, code decides it." Who works on what is already known without asking any agent:

- role, garden and state come from the roster;
- the line comes from the standing (`tendy.standing`);
- the branch and changed paths come from `git diff --name-only $(git merge-base origin/main HEAD)` in the Tendy's worktree.

The paths are computed at read time by `memory.readHere` on the machine that hosts that worktree, so they are never stale and no agent spends a turn on them.

`memory.now` duplicates `tendy.standing`, which is a second verb for one act. If code cannot read the standing line yet, change that module ("kit change, code is not written in stone").

## D5, the history bound: drop the oldest, and rise on end

Refusing a write when history is full gives the agent nothing it can act on. A window of the newest memories is the right bound.

Rising on end keeps history alive. On end, code writes the Tendy's derived snapshot plus its result (`tendy.leaveResult`) as one kept memory. Note that Home will collect everything that rises, so 200 per garden will cut Home's history short. Make the count a named constant and watch it; do not let it become a target.

## Draft issue: `memory.keep({where})` lets the agent pick the audience

`where: inside | beside` breaks "An agent never picks … who receives its output". Keep every memory in the writer's own garden. Its peers reach it at distance 2. "The shared information between them" is their parent's memories (distance 1 to each child) plus whatever rose there when Tendies ended. The tool set becomes `keep {about, words, touches}`, `recall`, `forget`, and `readHere` for Tend's hand only.

## D6, the handoff: the guardian's garden takes it, by the same code that takes it itself

The draft asks a busy Builder to review by mail, with new tools. That wakes it mid-build, and it cannot post through `pr` (see the first fact). The ask has a symmetry the draft misses: "take it itself" means a Reviewer inside the watcher's garden. "The guardian takes it" should mean the same thing in the guardian's garden. Every Tendy is a garden.

How it works:

1. **The watcher picks a guardian.** Reviewers' `look` (the watcher, unchanged in kind) keeps `intake.ts`, reads `pr.diff` page 1 for the paths, and asks each machine's `memory.readHere` for the derived snapshots. A pure function then picks the guardian (D9).
2. **The ask is kept on the guardian's machine.** The watcher calls `tend.onMachine(machine, "reviewers.askHere", {pr, head, guardian})`, a tool only Tend's hand may call. This is the `values.readHere` pattern. If it fails or takes longer than 25 s, the watcher takes the PR now.
3. **The guardian's own listener starts the Reviewer.** The role carries `reviewers` from Home's settings ("Each role's toolkits here"). Its listener `take`, every minute and running as the guardian, finds the ask kept for it. It then calls `startHanded({role:"reviewer", parent: me, from:"brief", once: pr@head})` with the same part `reviewer`. That passes `handedParentRefusal` and `belowRefusal` with no change to core.
4. **What the Reviewer starts with.** Code builds its brief from the guardian's snapshot and the kept memories that touch the paths. `memory.recall` puts the guardian's garden at ring 0 for it.
5. **The fallback is the same function, pointed at the watcher's own garden.** It runs when:
   - there is no candidate;
   - the ask failed;
   - no Reviewer has started within 15 minutes (Automations off there, or the start was refused);
   - the guardian or its Reviewer ended without a review posted.

   The watcher reads "posted" from GitHub facts, the way it does today, so no signal needs to cross back.

What this gives:

- No agent is woken, and no new tool reaches any agent.
- Posting goes through the existing gated part, so holds, `post-or-hold` and Auto Review all apply to the guardian's Reviewers too.
- The owner's configuration decides it. An empty carry list means no guardians, which is exactly today's behavior.

Two costs to state:

- **The watcher's own listener needs a gate.** A carrying Builder must not run `look` and start watching its own repository. Gate `look` on a reviewers toggle "Watch this repository's pull requests" that defaults to off, the way upkeep gates its base listener.
- **The guardian's live conversation is not what reviews.** A fork needs the guardian's own call (tend.ts:303). Asking the guardian itself to review is a product decision for the owner. I lean against it: it wakes a working Tendy.

## D7: rewrite `reviewers` in place

The owner asked for a "reimagining of the reviewers' garden". The standing rules say to port whole and that every setting survives, so Auto Review, the author list and the hold all carry over. User toolkits are copied one folder at a time and none imports another, so a separate `guardians` toolkit would have to copy about 2,700 lines or break that model.

## D8: a Reviewer inside the watcher's garden, never the head's own conversation

The README already says "The head takes no turn for it", and D6's symmetry depends on this.

## D9, scoring: a lexicographic rule with no weights

Candidates are live, non-helper Tendies in gardens whose repository is the PR's. Exclude any whose branch is the PR's head branch, since that is the PR's author.

Rank candidates in this order:

1. the most PR files their branch also changes;
2. the most shared directories at least two levels deep;
3. the most kept memories touching the paths in the last 30 days;
4. the newest commit.

The threshold is at least one shared file or deep directory. Show the reason on the board ("Fern: 3 shared files"). The draft's weights of 1 and 0.5, its decay and its "distance from the watcher" tie-break are tuning knobs that no one can explain.

## D10, who writes the history of a review: code

The part's `review.post` fill keeps "reviewed #12 (paths): verdict" as the Reviewer's memory. When the Reviewer ends, that memory rises into the garden it stood in: the guardian's or the watcher's. No new writer is needed.

## The smallest version worth building first

1. `memory` with `keep`, `recall` and `forget`, plus rise on end, `readHere`, and the board source `memory.near`. No snapshot and no fyi.
2. The derived snapshot in `readHere`.
3. Reviewers shows the guardian it would pick on each row and hands nothing. The owner watches the picks, the same way he is told to leave Auto Review off at first.
4. The `askHere` and `take` handoff, with the fallback.
