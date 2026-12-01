ID: AFTER-160
Status: doing
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A Gardener's board organizes the gardens it starts

**Why**: 1 Dec (FD-R309, FD-R310, FD-R314). A Gardener started five project gardens: each carried a plant word nobody chose, the page that ordered them sat under the cards, the cards stood in one narrow column, and its table was cut at the right. His words: "There is some room for improvement is how the Gardener is organizing the workers and their quesitons". The order list had been raised as a layout proposal: "That is not the correct use of propose. It should be for things that are going to last, outlive this session, like the Reviewers gardener proposing a new way to display a review. This is a one off and agents should be able to express those with the current kit". And every garden inside showed "No repository": "The parent, should have added that by default on the monorepo".

**What**: Three parts on one branch.
1. A start takes a required name, and the started Tendy and its garden go by it. What organizes the work stands before "Working here", which flows in rows across the width; a table wraps inside its card and a sideways wheel scrolls the table, not the board.
2. A list, a table or a note for the work at hand is shown with `board.note`: a card of a title and markdown that code places before the Tendies working there, with no proposal and nothing for the person to keep. The proposal tools say a proposal is for what lasts beyond the piece of work.
3. A garden started inside has the repository of the garden it starts in, decided by code; when that garden has none, the question is asked once there. That is the default only (ruled 08:57): a Gardener may name another at the start, and a garden inside may be given another afterwards, always among the repositories its machine already holds.

**How**: Branch `brian/gardener-organizes`. Parts 1 and 2 gate the next install ("you are green to install when you have fixed the layout issue and better use of the board"); part 3 follows. The door for a one-off was first `board.describe`; a weak model rewrote the whole board with it in four of six runs, so placement moved into code. **Left**: a note has no way off the board but a rewrite; on a phone the board opens scaled so "Working here" reads as a half-width column; at 1440 the right of the canvas stays empty (his to say whether that is part of "better use of the board").
