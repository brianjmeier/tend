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
