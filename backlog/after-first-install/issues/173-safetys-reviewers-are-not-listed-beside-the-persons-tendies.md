ID: AFTER-173
Status: in-review
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# Safety's reviewers are not listed beside the person's Tendies

**Why**: 1 Dec (FD-R344), installed 0.1.25. Each Tendy that Safety guards gets a reviewer, a helper Tendy with its own plant name, and the sidebar lists it under the Tendy it reviews as if it were one of the person's workers. His words: "I dont like that I can see Safety agents along side other agents on the sidebar. We should hide them and have a different way to check their sessions."

**What**: A reviewer is in no list of Tendies, no count, and raises no unseen mark or alert of its own: what it refuses already reaches the person as an ask. Settings › Safety has one list, Reviewers: a row per reviewer named by the Tendy it reviews, where it runs, the program and model it runs on and when it last judged, with a press that opens its conversation. With a reviewer's conversation open, the window says "Safety's reviewer for" that Tendy and the way back is that Tendy.

**How**: Lane `brian/safety-quiet`. One function owns who is listed and every list reads it. The second half of his words, "running on Sonnet on Claude Code and on Deepseek if Claude Code is out of usage", is his own fallback map and is set in his Settings, not in code; the lane reads and reports whether a map can apply to reviewers alone and whether running out of usage moves a reviewer on by itself. A press on a Safety ask that opens its reviewer waits for the ask-card lanes.

## Comments
2026-12-01: built on brian/safety-quiet: isListed beside homeOf in the view package owns who is listed; the sidebar, Jump, a board's Tendies lists, Always running, Holds, a machine's count, plots, Settings' gardens and leaving read it. Home's settings end in a group "Safety's reviewers", a row per reviewer named by the Tendy it reviews, with where it runs, its program and model, when it last judged and "Open its conversation". A reviewer opened is headed "Safety reviewer for <Tendy>", its path leads back through that Tendy, and the sidebar marks that Tendy's row as chosen.
