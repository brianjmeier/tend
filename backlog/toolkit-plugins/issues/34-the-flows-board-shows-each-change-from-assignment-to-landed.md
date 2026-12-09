ID: PLUG-34
Status: in-review
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: PLUG-32, PLUG-33, PLUG-37
Spec: [Toolkits, roles and flows](../flows-spec.md), "Units: one way in, one typed result out"

# The flow's board shows each change from assigned to landed

**Why**: The flow's region shows who builds and who reviews. It does not show where a change stands: there is no pull request, no verdict, and nothing past "pull request ready". It also reads one garden only. In the field test, Home's region said "No Builder yet" while a garden under it ran seven Builders, and a Builder that had been idle for 12 hours still showed "building". Gardeners drew second boards by hand to see pull requests and merges, and those boards went stale. Once units leave typed results (PLUG-30, PLUG-31) and the flow keeps a record of each change (PLUG-32, PLUG-33), the board can say where each change stands without reading anyone's words.

**What**: The flow's region draws one work node per change. Its title is the work it was assigned, clipped to the graph's 8 words. Its line names the round and the verdict, such as "round 2 of 3, changes asked". Its state is one of a closed set: `waiting`, `assigned`, `building`, `handed in`, `in review`, `changes asked`, `approved`, `ready`, `waits on you`, `in the merge queue`, `landed`, `stalled`, `stopped`. When the change has a pull request, whoever opened it, the node's title opens it. This ticket is the only writer of the board's step.

In the garden that runs the change, its Builder and its Reviewer are drawn as Tendies, with edges to the change ("builds", "reviews"). A ticket that waits on others (PLUG-33) is drawn `waiting`, its line naming what it waits on, with an edge to each.

Each state comes from the flow's record and the units' typed results, never from a Tendy's free words. A Reviewer whose words say "approved" moves nothing.
- `handed in` and `stopped { why }` come from `build.handedIn` (PLUG-30). A stop's why becomes the line.
- `in review`, `changes asked` and `approved` come from `review.reviewed` (PLUG-31) at the record's head.
- `stalled`: the Tendy that owes the next result reads `owing: "missed"` on the roster (PLUG-30): it was reminded and went idle again. A Tendy that is waiting on the person, held, or moving is not stalled, and its node keeps its step.
- `stopped` also reads when the change's Tendy ended before leaving a result, or when `pull.state` is `closed`.
- `waits on you` reads while PLUG-33's land ask stands at the record's head. `in the merge queue` reads while `pull.state` is `queued`.
- `landed`: `pull.state` is `merged`.

A change's record outlives its Tendies and goes when the garden that ran it ends.

A garden above sees the changes of every garden under it. It draws them as work nodes only. Every node stands in the lane of the garden that runs its change, its own changes included, with the lane name clipped to 4 words. In every garden, when the nodes would pass the graph's 40, landed changes leave first, then stopped ones, oldest first. The region's name adds how many were left out.

The `review-loop.flow` tool returns the same reading the person sees. The region keeps its name, "Who builds what", until the name in PLUG-33 is given (ruling 5).

Known limit: Home reads only the gardens on its own machine, because the toolkit store belongs to one daemon.

**How**: Paths are in `toolkits/review-loop/` as PLUG-32 and PLUG-33 leave it.
- **Where the region is.** It is `components.flow` and the first region of `head`, a `bound-graph` on `review-loop.flow` in `index.ts`.
- **How the source is read.** It is published with `params: []` and read per garden: `read: (tend) => flowOf(tend, tend.caller.garden)`. The daemon reads it once for each garden that shows it (`gardenReadings` and `readFor`, `apps/daemon/src/listeners/index.ts:162-169,378-383`). The fake garden reads it the same way (`packages/tend/src/testing/garden.ts:1606-1620`).
- **Gardens under the reading garden.** `flowOf` takes only `entry.parent === head`, which is why Home's region was empty. It changes to read every garden under the reading garden through `treeBelow` (`packages/tend/src/ports.ts:113`). Each change's record is read from the toolkit store, keyed `${head}/${tendy}` (PLUG-32). That store belongs to one daemon (`toolkitStore`, `apps/daemon/src/runtime/index.ts:230`), which is the known limit.
- **Clipping.** Titles and lanes are clipped the way the pr train clips them (`clipped`, `toolkits/pr/train-graph.ts:43-47`), within `NODE_TITLE_WORDS` (`packages/kit/src/parts/graph/graph.ts:11`) and `NAME_WORDS` (`packages/kit/src/given.ts:43`).
- **Lanes.** Every node gets a lane, because once one node stands in a lane every node must (`unlaned`, `graph.ts:128-132`).
- **The step.** `builderStep` and `APPROVED_STEPS` are replaced by one step read from PLUG-32's record (`assigned`, `round`, `handedIn`, `pull`, `verdict`), PLUG-33's `queued`, its ask and its waiting tickets, `build.handedIn`, `review.reviewed` and the roster. This ticket adds `movedAt`, the time the record last moved, read from `tend.world.clock`, never from `Date.now()`, so the oldest leave first, and `asking`, the key of the ask the change's record raised, which the head's look clears once that ask is no longer open, so every garden reads the same `waits on you`.
- **`assigned`.** It reads while the Builder has taken no turn since the assignment (`RosterEntry.turns`, `ports.ts:24`).
- **Keeping records.** The `ended` hook deletes every key that names the ended Tendy, so a change's record vanishes with its Builder. It changes to remove a change's record only when the head part of the key ends, which is the garden that ran it.
- **The node's address.** It is the record's `pull.url`, written in the work node's sixth field, `""` for none (PLUG-37).
- **What the board never reads.** A Tendy's roster `result.outcome` or words. It reads only the record, the units' typed reads and the roster's `owing`, `state` and `turns`.

**How it is proved**: These are plain bun tests on the fake garden, each under 2 s, with the clock moved only by `g.advance`. In `toolkits/review-loop/index.test.ts`, under "the flow on the head's board", each reading goes through `g.reading(head, "review-loop.flow", {})`:
- One change walks every state in order: assigned, building, handed in with its pull request's address on the node, in review round 1 of 3, changes asked, round 2, approved, ready, in the merge queue, landed.
- A pull request closed unmerged reads `stopped`. A merged one reads `landed`, and stays drawn after its Builder ends.
- A land ask in a garden reads `waits on you` there and in the garden above, and the step moves on in both once the person clears it.
- A Builder that is idle with no result reads `building` after its first miss and `stalled` after its second. A Builder waiting on the person reads its step through both.
- A Builder that leaves `stopped { why }` reads `stopped`, with its why as the line. A Builder that ends with no result reads `stopped`.
- A Reviewer whose free words say "approved", with no typed review, leaves the node where it was.
- Ticket B waiting on A reads `waiting`, its line naming A, with an edge to A.
- Home with two gardens under it, each running a change, reads both, each in its garden's lane. Each child garden reads only its own change, with its Builder and Reviewer drawn in its lane. Home with nothing under it says `NOTHING_STARTED`.
- Fifteen changes under Home draw at most 40 nodes. Fifteen changes inside one garden, with Builders and Reviewers drawn, also draw at most 40. In both, landed changes leave first and the name adds the count.
- The `review-loop.flow` tool answers the same reading.

## Comments

- 2026-12-09: filed from the flows spec's units section (Brian: "Take the leans").
- 2026-12-09: aligned with PLUG-30 to PLUG-33: stalled reads the roster's missed round and `STALL_MS` goes; landed and queued are read from `pull.state`, written by PLUG-32 and PLUG-33; the states come from `build.handedIn` and `review.reviewed`; PLUG-33's board steps move here; paths are under `toolkits/review-loop/`.
- 2026-12-09: PLUG-37 (a work node's web address) split out so each slice lands on its own.
- 2026-12-09: built; the queue step reads `in merge queue`, as a Graph state holds at most 3 words. A node's title is the ticket's key, which outlives the rounds (the brief gives way to findings), and a taken change's is `owner/repo#number`. `handed in` carries no address until the look finds the pull request, since the hand-in's typed result holds none. The rounds-used-up and Reviewer-gone asks also read `waits on you`. `waits on you` from a land ask reads the open asks in the reading garden, but a garden above reads the record's `askedAt` for gardens under it, as open asks are only the reader's own. The head node and its `started` edges are gone. Change records now stay until their garden ends, so the separate `ticket/` records for an ended Builder are deleted: the look skips a change whose Tendy ended, and settles its pull request when it is queued or waited on. The proofs read through the `review-loop.flow` tool, with `g.reading` in the waiting test and the empty-garden test, so advancing the reading's clock does not run the look between scripted GitHub answers.
- 2026-12-09: review round: a restarted ticket keeps one record per key for the plan and the board, the live one, else the one that moved last, so a waiting ticket reads the ticket's last Builder. `waits on you` from a land ask reads the record's `askOpen` in every garden, cleared by the head's look, so a board can lag the person's answer by one look. The proof now puts the pull request's address on the node from `in review`: the hand-in's typed result holds no pull request, and reading one at hand-in means `build.handedIn` returning it. Open for Brian: keep it so, or have the hand-in carry its pull request.
- 2026-12-09: second review round: an ended Tendy reads `stopped` only when it left no result; one that handed in keeps its step, and the head's look reads every ended change's open pull request, so a merge or close after its Tendy ended reads `landed` or `stopped`, and a queued one GitHub takes out of the queue reads open again. Every ask the record raises (land, rounds used up, Reviewer gone) is kept as `asking` and cleared once answered, and a waiting ticket's ask the same way: once answered, rounds used up and Reviewer gone read `handed in` with their line, and the waiting ticket `waiting`. The first proof keeps its filed wording, the address from `handed in`, which the build does not meet: the node shows the address from `in review`, as the hand-in's typed result holds no pull request. Open for Brian: accept the address from `in review`, or have `build.handedIn` carry the pull request.
