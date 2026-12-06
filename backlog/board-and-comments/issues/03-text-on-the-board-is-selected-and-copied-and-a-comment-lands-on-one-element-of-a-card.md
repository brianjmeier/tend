ID: BOARD-03
Status: done
Landed: bcf3cb3ce8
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
- 2026-12-05, Fixer (`brian/board-03-dec5`), second review. Leans taken:
  - The Builder and the Gardener hold `board.comment`. It takes the element's mark (`question 2`, `option Per plan of question 2`) beside the quote, so an agent names the element the person's press names, and the two leave the same thread and sentence.
  - A Tendy's threads are those on its cards and those it opened; `board.threads` lists both, naming the other Tendy's card for the second.
  - What a card's comment will be on is one value, the selection's `inner`: words dragged, a block or list item pressed, or an element pressed in the comment mode. The bar's words and its Comment both read it, so a page card says `Comment on the words “…” in <card>` like every other card, and keeps the picked item. A word drag on a page card that is not selected selects it.
  - Words selected with no drag, as a long press does on a phone, select their card too (a `selectionchange`), with no move of the camera. A tap on a non-canvas card already selects it in the unit bed; the 390 px emulation that found no route was not reproduced there.
  - A page's blocks keep one shape whether or not the card is selected, so selecting the card no longer drops the words just selected.
  - The wash, hovered or open, is on the element the comment takes (the list item or row), not its block.
  - The composer opens below the washed element, on a canvas and off it.
  - A block's pin stands in the block's own right gutter, inside its card, so the Tendy's bubble never covers it. This replaces the AFTER-161 rule that the dot stands past the card's edge.
- 2026-12-05, lander, result on main at `bcf3cb3ce8`:
  - Subtracted: the separate "a word drag leaves the card unselected" rule and the dot past the card's edge; every card's comment is one `about` (the card plus `on`), with no new kind of comment.
  - Added: Comment on selected words in any card, quoting them; a comment on one element (paragraph, list item, row, question, option) placed by one owner (`apps/app/src/comments/element.ts`); `board.comment` for Tendies through the person's own path, held by the Builder and the Gardener.
  - Proved: on the head rebased on `origin/main` (conflicts in `packages/tend/src/tend.ts`, `toolkits/board/index.ts` and the Builder's and Gardener's tool lists, each resolved by keeping main's change and adding `board.comment`), `check-types`, `check-deps`, `bun run test` (13766 pass, 0 fail), `test:shell` and `test:seal` (rows 31 to 33 drag words and ground in the WebKit bed) all green.
