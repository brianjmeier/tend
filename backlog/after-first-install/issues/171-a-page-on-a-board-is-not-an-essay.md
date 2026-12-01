ID: AFTER-171
Status: done
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A page on a board is not an essay

**Why**: 1 Dec (FD-R337), installed 0.1.25. His words: "That amount of prose should be ilegal on tend". A Builder's page: numbered sections and lists of forty and more sentences.

**What**: Code refuses a page that shows more than 200 words at once, holds more than 1,200 with its folds, or has a paragraph or list item over 40. The refusal gives the count against the bound and says what a board is for: a picture, a table, one short line per item, and reference behind a fold with a summary. A fold opens and closes with one press, by keyboard too (FD-R340: today a fold on a page cannot be opened at all), reads like Tend and takes comments on what is inside it. A page already kept stays drawn until it is next drawn.

**How**: Branch `brian/board-pages`, with AFTER-170. The count is made where a page is accepted, for html, markdown and scripted pages alike. The numbers are named constants and his to change. The tool's words are tried on a weak model with a task that invites an essay: it must end in an accepted page within two tries.

## Comments
2026-12-01: built on `brian/board-pages` (board-pages). A page showing over 200 words, holding over 1,200 or with a paragraph or list item over 40 is refused with the counts and what a board is for, html, markdown and scripted alike; markdown holds a fold as `<details>`/`<summary>` lines. A fold on a page opens and closes with one press or Enter/Space, says whether it is open, and its comments land inside it. The prompt work (FD-R339) is not done. Report: `/Users/brianmeier/dev/tend-worktrees/board-pages-REPORT.md`.
2026-12-01: `board.page` and `board.scripted` say, before colours and bounds, that a page is the last resort, with an example of a stack holding a heading and a list that `board.draw` draws. On haiku the first try was accepted 6/6 for the plan, 6/6 for the tickets write-up and 5/6 for the two-minute status. The shared text on what a board is for went to the `brian/board-parts` lane.
2026-12-01: fix round. The check stays one pass on a tag that never closes; a refusal names the kind of block that ran over (paragraph, list item, table cell, code block), its first words and what to do with it, and a long table is told to show the rows that need the person; a refused redraw says the kept page stays as it was; a closed fold shrinks its card. Part 3's short text on what a board is for is not this ticket's: the parts lane (`brian/board-parts`) owns it.
Left, by the lead's ruling: a language written without spaces counts a run of its characters as one word.
Left: `details::details-content{content-visibility:visible}` in a page's style shows a closed fold's words in WebKit 18.4 and later, and they are counted as folded.
Left: a `<details>` written inside a `<table>` is moved out of it by the parser, so its rows show while the check counts them as folded.
2026-12-01: on the owner's example of a map of cards and chips, the showing bound now counts prose only: words in showing runs of more than 12 (`PAGE_PROSE_RUN`). Labels, chips, cards and cells do not count, a span ends a run, 40 a run and 1,200 in all stay, and a table is no longer a case of its own. Left: an essay cut into runs of 12 words passes up to the ceiling of 1,200 words in all.
Left: the check cannot tell a tone on an element that names no state, as Haiku's tone-waits on a "waits on the seed beds" cell (2 of 6 plan runs): such a cell holds the state's own word, so only the words in `PAGE_COLOURS` steer it.
2026-12-01: rebased on main after the Gardener lane: a page's holder is as wide as the room its card gives, with no 720 of its own, a scripted page is held to that room as a page without scripts is, the room is set on a page before it is first measured, and the frame takes the room again each time it changes. Pictures and the seal bed wait on the lead's word.
Left: ~~on a phone a page's own drawing of boxes that shrinks to fit ends with words of about 6 px, unreadable, while the table under it reads well. Boxes with arrows belong to the Graph part (AFTER-172), which stacks its lanes on a narrow screen; once it is on main, the page tools' text says so.~~ Done on `brian/board-parts`: both page tools say boxes with arrows are a Graph and many like things a Table, drawn with board.note, since a page's own drawing shrinks on a phone until it cannot be read.
