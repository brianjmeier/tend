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
  - A drag that selects a card's words now selects the card (no pan), so its bar offers `Comment on the words “…” in <card>`. This replaces the rule that a word drag left the card unselected.
  - The element is the nearest paragraph, list item, row, heading, quote or code block holding the words, or a mark the card names (`data-comment-element`): an ask marks each question (`question 1`) and each option (`option Per plan of question 1`). Its selector is kept with the quote; when the element is gone, the comment's dot falls back to the card's corner.
  - An option is a button, so its words cannot be selected: in the comment mode (N) a press on any element of a card comments on it and does not press it. Outside the mode, an option is commented on as part of its question or the card.
- 2026-12-05, Fixer (`brian/board-03-dec5`), after review. Leans taken:
  - A Tendy comments with `board.comment` (a card by its kind and name, the words it quotes, the body). It goes through the same `deliver` as the person's Send, so both keep one thread per card and send the same letter. Every thread now names who opened it (`from`); a thread kept before without one reads as the person's.
  - Who is told: a Tendy's comment is mailed to the card's Tendy, in a letter that names the commenter. A reply is mailed to every Tendy in the thread but the one replying, and the Tendy that opened a thread may reply to it and resolve it.
  - An agent names no selector: its comment quotes words only, and is placed on the tightest element holding them. With no quote it is on the card as a whole.
  - One owner places a comment on an element (`apps/app/src/comments/element.ts`): selector and quote first, then the quote alone, then the card as a whole, marked "The words it was on have changed." Cards and pages share it. A markdown page's list items and table rows take comments through it; on a page drawn in line, not on a canvas, an item's thread shows with its block.
  - An option's mark names its question (`option Per plan of question 1`), so two questions with the same option are two elements. A mark is said by its name ("On question 1 in …").
  - One sentence everywhere: `On the words “…” in <card>`, curly quotes, inner quotes turned to single ones.
  - The composer opens at its element's top, and the element keeps a quiet wash while it is open. With no room above a card in a scrolling region, its bar stands inside the card's top edge.
  - The WebKit bed drags across a region card's words with dispatched pointer events. WebKit refuses `execCommand("copy")` without a person's press, so the bed checks Copy by a copy event: nothing in the app takes it over, and it carries the selected words.
