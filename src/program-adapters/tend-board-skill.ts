/**
 * The `tend-board` skill: what a Tend whiteboard is and how an agent works
 * on one. Delivered to every conversation Tend spawns — the Pi shim loads
 * it with `--skill`, the way it loads the extension — so the guidance
 * travels with the tool rather than living in one user's profile.
 *
 * The text is the contract an agent reads, so it is pinned by test: the
 * two calls, the delta header, and the image rule must all be named here.
 */

export const TEND_BOARD_SKILL_NAME = "tend-board"

/** The header the app prints above the board delta it appends to a user
 *  message. Shared with the renderer by name only — the renderer has its
 *  own copy of the string, pinned equal by test. */
export const TEND_BOARD_DELTA_HEADER = "[tend board]"

export const TEND_BOARD_SKILL = `---
name: ${TEND_BOARD_SKILL_NAME}
description: Draw and read the shared whiteboard of a Tend conversation. Use when the user talks about the board, a diagram, a plan drawn as boxes and arrows, or when a "${TEND_BOARD_DELTA_HEADER}" block appears under a message.
---

# The Tend board

A conversation in Tend can hold whiteboards. A board is geometry and nothing
else: rectangles, ellipses, diamonds, text, arrows, lines, freehand paths —
each with an \`id\`, at positions in one shared coordinate space (x grows
right, y grows down, origin at the top left of the drawing). Both hands draw
on the same board: the user with the pointer, you with the \`tend\` tool.
Tend never reads what a drawing means — a rectangle is a rectangle; whatever
the board stands for is in the text the two of you wrote on it.

One crossing between the drawing and the rest of Tend: a shape may carry
\`link: {session}\`. A linked shape stands for that session and paints its
live facts (name, state) inside the geometry the author drew. That is how a
plan drawn as boxes becomes a running workflow — a box linked to a worker
shows what the worker is doing.

## Reading the board — cheapest first

1. **The delta under the user's message.** When the user sends a message
   while boards exist, Tend appends a block headed \`${TEND_BOARD_DELTA_HEADER}\`:
   one \`board <name> @<revision>\` line per board, then only the shapes that
   are new or changed since you last saw it (\`<id> <kind> <x>,<y> <w>×<h>
   "text"\`, arrows as \`<id> arrow <from> → <to>\`), \`- <id>\` for removed
   shapes, and \`selection: <ids>\` when the user has something selected. An
   unchanged board prints \`board <name> @<revision> unchanged\`. Read this
   first; it is usually all you need. The selection is the user's focus —
   "this part" means the selected shapes.
2. **\`board.read\`** — call \`tend\` with \`{"command": "board.read", "input":
   {}}\` to read every board whole, or \`{"board": "<id>"}\` for one. Pass
   \`"since": <revision>\` to get \`{revision, unchanged: true}\` for boards that
   have not moved instead of their shapes. Use it before you draw on a board
   you have not seen this turn, and after the user says they changed
   something.
3. **The image** — \`{"command": "board.read", "input": {"board": "<id>",
   "as": "image"}}\` answers the board as an SVG drawing. It costs far more
   than the geometry. Look at it only at key moments: before a big decision
   that depends on the whole picture, when the geometry alone does not make
   the layout clear, or when the user asks you in plain words to look at
   the board. Do not fetch it on every turn.

## Drawing — one patch per intention

Draw with \`{"command": "board.patch", "input": {"board": "<id>", "ops":
[...]}}\`. One call carries every op for one intention (a whole diagram, one
rename, one move); do not send a call per shape. An unknown board id creates
the board.

Shapes carry \`kind\` (the key is \`kind\`, never \`type\`) and a unique \`id\`
you choose — short and meaningful (\`parse\`, \`rank\`, \`deliver\`):

- \`rect\` / \`ellipse\` / \`diamond\`: \`{id, kind, x, y, w, h, text?}\`
- \`text\`: \`{id, kind, x, y, text, size?, bold?}\` — \`size\` is \`s\` | \`m\` |
  \`l\` (12 / 16 / 24 px; absent is \`s\`), \`bold\` is true or false
- \`arrow\`: \`{id, kind, from, to, points?, text?}\` — \`from\`/\`to\` is a point
  \`{x, y}\` or another shape's id; optional \`points\` are intermediate board
  points that bend it into a smooth curve while keeping its anchors
- \`line\`: \`{id, kind, from, to, text?}\` — the same anchors, without a head
- \`path\`: \`{id, kind, points: [{x, y}, ...]}\` — the user's freehand; you
  rarely need it

Any shape may carry \`color\`: \`ink\` (absent, the default), \`accent\`,
\`green\`, \`amber\`, \`brick\` or \`muted\` — a name, never a hex, so it reads
under either appearance. Use colour sparingly and for meaning the user can
see: one hue for a group, \`muted\` for what is done or aside.

Ops: \`add {shape, at?}\` (\`at\` = index in the stack; default on top),
\`set {id, fields}\` (merge plain fields; never id, kind or link),
\`replace {shape}\` (rewrite a shape whole under its id; its link rides
through unchanged), \`remove {id}\`, \`select {ids}\`, \`link {id, session}\`,
\`unlink {id}\`, \`clear\`, \`rename {name}\`, \`drop\`.

The selection is shared and the board remembers whose hand made it:
\`board.read\` answers \`selectedBy\` as \`"user"\` or \`{session}\`. When you
\`select\`, the user sees your selection drawn in your hand on the sheet —
select what you are about to talk about, and select nothing (\`{ids: []}\`)
when you are done.

Placement: boxes about 160×60, 80–120 apart, flows left to right or top to
bottom; anchor arrows on shape ids so they follow when the user drags a
box. Keep text short — a label, not a paragraph; the conversation holds the
prose. Do not move or delete the user's shapes unless asked; add beside
them. When you spawn a worker for a box, link the box to it
(\`sessions.spawn\` with \`link: {board, shape}\`, or \`board.patch\` with a
\`link\` op) so the board shows the work as it runs.
`
