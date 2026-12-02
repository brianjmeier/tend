ID: AFTER-189
Status: done
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# The plan-to-Fixer flow comes with a skill and a graph of its Tendies

**Why**: 1 Dec: "how can I trigger flow on tend?" and "for the plan -> fork -> build -> review -> builder turns into fixer flow we have discussed for example. I would expect a skill and want ui to come with it so I can see the tendies on a graph like workflow ui". Today the parts exist and are not joined: his review loop toolkit starts and reviews Builders, `garden.fork` forks a conversation, and nothing shows the flow or teaches the head to run it.

**What**: In the review loop's toolkit (user space, FD-R18), not in core:

- A graph of the flow on the board of the Tendy that heads the garden, live: one node for the head, each Builder and each Reviewer, saying the role worn now (an approved Builder reads Fixer) and the step in words (building; handed in; in review, round 2 of 3; changes asked; approved; pull request ready; waits for you); edges named started and reviews; a press on a node opens its Tendy; an empty flow says how a Builder is started. No legend, no id, phone first.
- A skill the toolkit hands the head, from a plan to Builders: one Builder a ticket, each by `review-loop.start` with its own key. The tools' own words stay enough without it.
- `review-loop.start` starts its Builder as a fork of the planner's conversation where the program can carry one over, fresh otherwise and said so.

**How**: Brief `flow-graph-BUILD.md`, branch `brian/flow-graph`. A map first (what the loop keeps, how a toolkit draws on a board, whether a toolkit can hand the head a skill, what the fork needs). The graph is drawn by the kit's Graph part (AFTER-172), never a second drawing. The skill is tried as agent texts are: a reader round and a weak-model trial. The fork waits for the start lane (AFTER-104) to be on main. Core changes only by a generic piece the SDK lacks. After landing, his copy in the setup repository is carried over.

**How it is proved**: With three tickets agreed, the head starts three Builders, and the graph shows each through building, review and Fixer without him opening a Tendy; pictures at 1440 and 390.
- 2026-12-01: built on brian/flow-graph (not pushed): the review loop publishes `review-loop.flow`, drawn on the head's board by the kit's Graph (a new `bound-graph` region and a step line under each Tendy card), one column on a phone; a toolkit now declares `skills` and the head holds "from a plan to Builders" (reader rounds two right in a row; Haiku trial 15 of 15 right starts); the fork waits for the start lane on main. His setup copy of the toolkits needs `skills: []` on each before it loads on this.
- 2026-12-01: lead's rulings (FD-R383) built: the loop keeps whether its pull request ended ready or gone and reads the older settled flag as ready; review-loop.start proposes the flow on its head's board through tend.propose when the board does not show it. Rebased onto 672d753ca3; the fork still waits.
- 2026-12-01: left as it is, ruled on review: a graph with lanes too wide at 390 px still scrolls sideways inside its card, since only a graph with no lanes is drawn in one column.
- 2026-12-01: left open, found on review: a Builder moved to another machine takes the record of its handed parts with it, so the head's machine no longer finds it and the flow stops drawing it. Across, the layered layout orders a column by its own rule, so a Reviewer with no edge into it can stand above the head; only the one column keeps the published order.
- 2026-12-02: on main at eefec45c94, whole suite 13 of 13 (FD-R402). His folder takes `from`, `skills: []` and the renamed start at the next install.
