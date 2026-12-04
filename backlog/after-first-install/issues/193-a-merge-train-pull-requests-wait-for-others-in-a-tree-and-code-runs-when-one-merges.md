ID: AFTER-193
Status: in-review
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A merge train: pull requests wait for others in a tree, and code runs when one merges

**Why**: The person, 1 Dec: "we should have this concept that you can check on claude code desktop I used for the monorepo called the merge train. Sometimes prs need to wait for others even though they are not stacked (or if they are no matter) so we create a tree of prs with listeners on the edges and code that runs when others merge. This is similar to the pr rules we had on stations and also the stacked pr rules, but generalized with listeners."

He ran it by hand that day: a lead session kept a list of pull requests, each naming those that must merge first, and a loop that queued each to merge once it was approved, green, not a draft and based on main with everything it waits for merged. The loop woke the lead when one was queued, merged or dropped out of the queue; the session that owned each pull request then restacked onto main, left draft, asked for review again or said it was ready for the train.

**What exists**: For one pull request at a time, the toolkit has the merge rule `after: #<pr>`, gates by name that lift when a check passes, the stack's rules (a stacked pull request is not marked ready), and it keeps a pull request a draft with auto-merge off while a rule is unmet. Nothing holds the whole tree, nothing runs when the pull request on an edge merges, and nothing shows it.

**What**: To be shaped from the map, then ruled by the person before it is built.

- One thing in place of three: an edge from one pull request to another, stacked or not, with what runs when the first merges. The `after` rule and the stack's rules become cases of it, not siblings.
- A step on an edge is one call of any tool the Tendy that drew the edge may itself call, with a fixed input, run as that Tendy when the pull request the edge comes from has merged, once. Telling the holder is one such step, and it is how a rebase is asked for: the listener never rebases. No free code on an edge.
- A pull request that drops out of the merge queue, or conflicts after another merged, is said to its holder once, with why.
- The train is seen: a graph of the pull requests and their edges on a board, each node saying where it stands in words, drawn by the kit's Graph from what the toolkit publishes.
- Each pull request on the train says whether it merges when it is ready or waits for the person to merge. Only the person sets "merges when ready", ahead of time; a Tendy that adds a pull request can only add it as waiting for the person. Each node of the graph says which.
- Whatever else the person can do on the train (add an edge, take a pull request off, hold the train), a Tendy can do through the same tool.

**How**: Map first, read only: `toolkits/pr` (rules, gates, named gates, the keeper, the watcher, landing), the stack's rules, the old stations' rules on `origin/backup/main-before-gardens`, and what a listener and a published graph can do since AFTER-189. The map ends in the smallest shape and the rulings it needs. Built after AFTER-192, which is in the same files.

**How it is proved**: To be written with the shape.

## Comments

- 1 Dec, 21:19, ruled by the person (FD-R394): a rebase is the holder's job, the listener tells the holder to restack and never rebases by itself; and which pull requests merge when ready is his to decide ahead of time, one by one. Open: whether a step is one of a fixed list or one call of any tool the Tendy that drew the edge may itself call (the old app's run-time watch, UPK-254, which did not come over). A Tendy cannot set a listener while it runs.
- 1 Dec, 21:20, ruled by the person (FD-R395): a step is one call of any tool its drawer may call, as the old run-time watch did; it saves the extra turn a wake-and-do-it step costs. The shape is ruled whole.
- 2 Dec, 08:45: the read-only map is back (kept beside the worktrees, `merge-train-MAP.md`). Found: main's keeper never runs on a clock, so an `after` rule is released only when someone calls `pr.mergeRules`, `pr.ruleMet` or `pr.keepRules`; when the other pull request merges, the waiting one stays a draft, though the tool's words say otherwise. And FD-R394's reason is out of date for two roles: the Builder and the Fixer can set a listener with `tendy.listen`; the ruling on steps (FD-R395) stands unchanged. Proposed in six slices: the keeper looks when a waited-on pull request merges; the train holds pull requests and edges; the train is drawn; steps run once as their drawer; drop-outs and conflicts are said once; "merges when ready" and hold. Six rulings asked of the owner before slices 4 to 6: how Safety judges a step, whether "merges when ready" is GitHub's auto-merge or a merge call, whether the mark survives a push, what a waiting pull request does when the one it waits on closes unmerged, what happens to steps whose drawer ended, and whether a step that merges or releases a merge is refused. Taken by lean: one train per garden.
- 2 Dec, 08:55: the first real need. Four sessions of another program, each with its own order of pull requests, were handed to one garden through Home (FD-R413). Until slice 1 is built, whoever sees a merge calls `pr.keepRules` by hand for the ones waiting.
- 2 Dec, 08:59, ruled by the person (FD-R414): "I agree with all 6 leans". The six open rulings stand as the map's leans. Slices 1 to 3 are in build (brief kept beside the worktrees, `merge-train-BUILD.md`).
- 2 Dec, 09:41 (FD-R418): a second independent read found the same kinds of fault as the first (a failed write missing from the answer, a record written before its effect was true, nobody looking again once a moment had passed). No third fix round: the keeper is reshaped to compare what the rules want with what GitHub shows on every look, with an answer of settled, waits, failed or refused that every caller must handle; the clock calls the tool only when a write is owed, judged by Safety like a Tendy's own call; an edge and its rule are one move. A third reader reads it before it lands. Owed to the owner before steps run: whether a tool says of itself that it merges or releases.
- 2 Dec, 10:31 (FD-R422): the third independent read: half of the five kinds now hold by shape (the answer cannot hide a failure, a release is retried, Safety judges the clock's call, a standing state is told once). Still open: a failed write could go unretried through a saving of reads; a refusal GitHub answers for good was retried and reviewed on every look; the record was written from a copy read earlier; through the train a Fixer or a head could draft any open pull request. One more round by shape (kept beside the worktrees, `merge-train-ROUND4.md`), then the third reader again. The first real need stands: the garden that took over four sessions keeps its order by judgment until this lands.
- 2 Dec, 11:21 (FD-R427): slices 1 to 3 are on main (2fb17f34d7), after the third reader's re-read ("may land") and a landing suite of 13 green steps. Left as known: two trains can race the loop check; the cost on GitHub with many waiting pull requests is estimated, not measured; the older rule tools keep their reach. Slices 4 to 6 are not built. Not proved on a real GitHub.
- 4 Dec: the race this train leaves open, an edge left to a pull request no longer on the train under concurrent edits, is [REV-08](../../review-2026-12-04/issues/08-the-train-under-concurrent-edits.md).
