ID: BOARD-03
Status: in-review
Status was: doing
Type: feature
Created: 2026-12-01
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# Text on the board is selected and copied, and a comment lands on one element of a card

**Why**: 1 Dec (FD-R332), installed 0.1.25. His words: "Is bad that I can't select and copy text from the board and comment on specific elements from within a card". And, on my lean: "selecting and comment should also be a thing, commenting on the element, quoting the text".

**What**: A drag that starts on text selects it and Copy takes the words as written; a drag that starts on the board's ground pans, and the wheel pans everywhere. Selected words in any card offer "Comment": the comment is on the element that holds the words and quotes them. Each element a card is made of (a paragraph, a list item, a table row, one question of an ask, one option) takes a comment of its own, drawn as a dot beside it and listed with what it is on.

**How**: After the comment dots (AFTER-161) land, on the same code (`brian/selection-ring` holds the dots and the selecting press). First what each kind of card already allows; then the drag rule, tested with real presses in the WebKit bed, since a pan that eats a text selection is exactly what a unit test misses.

1 Dec: done on `brian/selection-ring`: a drag on words selects them for Copy, and the ground still pans. In the comment mode (AFTER-181) a press comments on a page's block or on the words under it in a frame, quoting them. Still to do: a "Comment" offered on selected words, and comments on one question or option of an ask.

- 2026-12-04: Brian, on 0.1.x: "I should be able to comment more granularly on pages, now is too wide." Still owed from this ticket: Comment on selected words, and comments on one question or option of an ask. Also owed under his rule "everything I can do agents can do": no agent tool creates a comment (`board.threads`/`reply`/`resolve`/`reopen` only, `toolkits/board/index.ts:296-326`).

## Comments

- 2026-12-05, Builder (`brian/board-03-dec5`): built "Comment" on selected words in any card and comments on one element of a card. Leans taken:
  - One model for every card: a comment's `about` is the card plus `on`, as pages already had. Regions, parts and asks take `on` too; a thread kept before without one reads as on the card as a whole. No new kind of comment.
  - A drag that selects a card's words now selects the card (no pan), so its bar offers `Comment on the words "…" in <card>`. This replaces the rule that a word drag left the card unselected.
  - The element is the nearest paragraph, list item, row, heading, quote or code block holding the words, or a mark the card names (`data-comment-element`): an ask marks each question (`question 1`) and each option (`option Per plan`). Its selector is kept with the quote; when the element is gone, the comment's dot falls back to the card's corner.
  - An option is a button, so its words cannot be selected: in the comment mode (N) a press on any element of a card comments on it and does not press it. Outside the mode, an option is commented on as part of its question or the card.
  - Pages keep their own path (blocks, spots). Comments on one list item or table row of a markdown page ("now is too wide", 4 Dec) are still owed: page blocks are top-level blocks.
  - Still owed, and a question for Brian: an agent tool that creates a comment. Comments are the person's today (`comments.send` refuses a Tendy, and a thread has no author). Letting a Tendy comment needs a thread author and a decision on who is told. Not built.
