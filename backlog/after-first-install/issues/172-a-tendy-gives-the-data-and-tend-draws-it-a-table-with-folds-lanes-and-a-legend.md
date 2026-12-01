ID: AFTER-172
Status: done
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy gives the data and Tend draws it: a table with folds, a graph and a legend

**Why**: 1 Dec (FD-R341), installed 0.1.25. A Builder wrote html by hand three times to show a plan in lanes and ninety tickets in groups, and each time something else was wrong: colours for white paper, words out of their boxes, a cut column, a wall of prose, folds that would not open, a white sheet on the dark board. His words: "we need better tools so agents don't need to think as much".

**What**: For what Tendies show most, a Tendy hands over the data and what it means and never picks a colour, a width or a font. Three parts of the kit: a table whose groups fold behind a name and a count; a graph, for which the Tendy gives nodes and edges and nothing else (FD-R342: "the agent provides nodes and edges and everything else is covered by code"), laid out and routed by code, where a node may be a Tendy drawn as its own card; a legend that says what each tone means. They show at once on the Tendy's own board as a one-off, read in light and dark, fit at every width, and each row, group and step takes a comment where the comment code allows it today. Limits are in code. One short text on what a board is for is read by every role that draws, and an html page is the last resort.

**How**: Branch `brian/board-parts`. First a map of the five ways a Tendy can draw today (`board.draw`, `board.describe`, `board.page`, `board.scripted`, `board.note`) and what each would take for these two shapes; then the parts, in the kit, drawn in `apps/app/src/descriptions/parts/`, with no new tool unless the map shows none can carry them. The graph's layout is `@dagrejs/dagre`, the one dependency added, on his word, behind one function in the app. Drawn at three widths in both faces with contrast measured. The words are tried with a fresh reader and on a weak model, which must make an accepted call with the parts and no html on the first try.

**Added 1 Dec** (FD-R350): the Legend part is withdrawn. A surface explains itself: a state is a short word on the row or the node, coloured by a tone, and a tone with no word is refused. Every role a person talks to holds the route that puts the parts on its own board, since a Fixer asked to explain "visually" had only a file or chat. The text on what a board is for says an explanation is drawn and chat points at it in one line; the tool that hands over a file says the same from its side. His words: "creating an html page to explain something to me is an anti-pattern in tend".

## Comments

- 2026-12-01: Built on brian/board-parts to the brief written before FD-R342: Table and Legend in the kit, drawn from data with limits by code, groups taking comments, a board-is-for text in the first words of every role holding a board tool, and the parts named with examples in board.describe. Lanes was built as the brief asked; the graph of nodes and edges that replaces it is not built. board.note taking the parts waits on the Gardener lane.
- 2026-12-01, later: the Graph replaces Lanes on brian/board-parts (no twin). A Tendy gives nodes [id, title, line, tone, lane] and edges [from, to, words], with what each tone means as its legend; dagre 3.1.3 places ranks and order behind one function in the app, and code stacks the lanes into bands, routes every edge around the boxes, picks across or down by the card's width and fits or scrolls. Limits by code: 40 nodes, 80 edges, 8 words a title and a line, 3 on an edge; an edge to an id no node has is refused with the ids there are. The Tendy node is not built: it needs a node kind the kit reads, the roster checked when the description is written, and a Tendy card that opens it. board.note taking the parts still waits on the Gardener lane.
- 2026-12-01, 13:20: per FD-R350 the Legend part is gone and the Graph has no tones: a state is one to three words on its cell or node, drawn as a chip in its tone, and a tone alone is refused. The board text says showing or explaining is drawn with the parts and chat points there in one line; files.give says so from its side. The grant of board.note and board.unnote to the Fixer, the Reviewer and the Reader is written and tested on top of the Gardener lane (board-parts-roles-patches), to land with it.
- 2026-12-01: landed on main at e72fefc7fd, the whole suite green on the rebased head. Not yet in a published build.
