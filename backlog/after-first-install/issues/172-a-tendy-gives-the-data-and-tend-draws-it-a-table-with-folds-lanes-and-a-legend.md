ID: AFTER-172
Status: doing
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy gives the data and Tend draws it: a table with folds, lanes and a legend

**Why**: 1 Dec (FD-R341), installed 0.1.25. A Builder wrote html by hand three times to show a plan in lanes and ninety tickets in groups, and each time something else was wrong: colours for white paper, words out of their boxes, a cut column, a wall of prose, folds that would not open, a white sheet on the dark board. His words: "we need better tools so agents don't need to think as much".

**What**: For what Tendies show most, a Tendy hands over the data and what it means and never picks a colour, a width or a font. Three parts of the kit: a table whose groups fold behind a name and a count; lanes of steps, each a title, one short line and a tone, joined by arrows; a legend that says what each tone means. They show at once on the Tendy's own board as a one-off, read in light and dark, fit at every width, and each row, group and step takes a comment where the comment code allows it today. Limits are in code. One short text on what a board is for is read by every role that draws, and an html page is the last resort.

**How**: Branch `brian/board-parts`. First a map of the five ways a Tendy can draw today (`board.draw`, `board.describe`, `board.page`, `board.scripted`, `board.note`) and what each would take for these two shapes; then the parts, in the kit, drawn in `apps/app/src/descriptions/parts/`, with no new tool unless the map shows none can carry them. Drawn at three widths in both faces with contrast measured. The words are tried with a fresh reader and on a weak model, which must make an accepted call with the parts and no html on the first try.
