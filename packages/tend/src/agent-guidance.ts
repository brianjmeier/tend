/** Editable default sources. Copy only at the author's request; launch never writes user files. */
export const TEND_BOARD_SKILL_NAME = "tend-board"
export const TEND_BOARD_DELTA_HEADER = "[tend board]"
/** The first words of the one message a person's sent batch of board
 *  comments arrives as. */
export const TEND_BOARD_COMMENTS_HEADER = "[tend board comments]"
export const TEND_BOARD_SKILL = `---
name: ${TEND_BOARD_SKILL_NAME}
description: Draw and read the shared whiteboard of a Tend conversation, and answer the person's comments on it. Use when the user talks about the board, a diagram, a plan drawn as boxes and arrows, when a "${TEND_BOARD_DELTA_HEADER}" block appears under a message, or when a "${TEND_BOARD_COMMENTS_HEADER}" message arrives.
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
   one \`board <id> "<name>" @<revision>\` line per board (\`board <id>
   @<revision>\` when it has no name of its own), then only the shapes that
   are new or changed since you last saw it (\`<id> <kind> <x>,<y> <w>×<h>
   "text"\`, arrows as \`<id> arrow <from> → <to>\`), \`- <id>\` for removed
   shapes, and \`selection: <ids>\` when the user has something selected. An
   unchanged board prints \`board <id> "<name>" @<revision> unchanged\`. Read
   this first; it is usually all you need. The selection is the user's focus —
   "this part" means the selected shapes. The id (\`b-pgx7v8\`) is what every
   call takes as \`board\`; the quoted name ("Board 1") is what the person
   calls it, and is never an id.
2. **\`board.read\`** — call \`tend\` with \`{"command": "board.read", "input":
   {}}\` to read every board whole, or \`{"board": "<id>"}\` for one. Pass
   \`"since": <revision>\` to get \`{revision, unchanged: true}\` for boards that
   have not moved instead of their shapes. Use it before you draw on a board
   you have not seen this turn, and after the user says they changed
   something.
3. **The image** — \`{"command": "board.read", "input": {"board": "<id>",
   "as": "image"}}\` returns a PNG image directly to your vision input — no
   file conversion or browser screenshot is needed. It costs far more
   than the geometry. Look at it only at key moments: before a big decision
   that depends on the whole picture, when the geometry alone does not make
   the layout clear, or when the user asks you in plain words to look at
   the board. A diagram written to the practices below does not need an image
   to be right; look at one afterwards to catch what the text could not show,
   and do not fetch it on every unrelated turn.

## A board is a drawing, not a document

Everything the user needs to *see* goes on the board; everything they need to
*read* goes in your reply. A drawing comes out right when it is written right,
so most of the work is in the text you write before you call anything.

### Practices

- **One diagram answers one question, and its title is that question.** A node
  that does not help answer it is not a node, and a second question is a second
  diagram rather than more boxes in this one.
- **A node label is a noun phrase or a verb phrase of at most 5 words / 40
  characters.** The helper's hard limit is 120 characters; 40 is the practice.
  No sentence, no comma, no parenthesis, no ticket number, no
  “(F3)” tag.
- **A sentence is not a label.** “the supervisor swallows SIGTERM so the daemon
  never restarts” is two nodes and an edge between them.
- **Every node sits on an edge.** A node nothing connects to is a note; say it
  in your reply instead of drawing it.
- **The relation rides the edge, in 1–3 words** — \`then\`, \`blocks\`,
  \`because\`. Never write the relation inside a node.
- **Arrows bind to shape ids, never to points.** An arrow given two ids is
  routed for you and re-routed whenever either box moves; hand-placed points
  are yours to maintain and go stale the moment anything shifts.
- **Place beside, never on top.** Read the board first: a new box goes beside
  an existing one with a gap (\`boardPlace\`, where your station offers it,
  does the arithmetic), and a new diagram goes below or to the right of what
  is already there. Nothing the user drew moves unless they ask.
- **A review finding is a colour or one more node**, never words appended to a
  label that already exists. “F1–F4 folded in” is a sentence in your reply.
- **One patch per intention.** Fix-ups are a second, small patch.

Shape and colour carry the kind so the label does not have to: rectangles are
things and steps, diamonds decisions and open questions, ellipses starts and
ends; \`green\` shipped, \`amber\` open, \`muted\` done or aside.

### The tools, and what each is good at

- **\`board.patch\`** — any shape and any change: add, edit a label, colour or
  link, group, remove, select, file cards. It changes a drawing however it came
  to be.

Tend also ships board actions a station may offer: placement beside a shape,
flowcharts drawn, read back and revised as source. A station offers them
only when its code includes them, so first look:
\`tend tools | grep board\` lists what your station has. The catalogue names
each one under the station's id — \`actions.<station>.boardPlace\`, where
\`<station>\` is your station's id, as that listing prints it; this guidance is
the same for every station and cannot print it for you. Call one like any
tool: \`{"command": "actions.<station>.boardPlace", "input": {...}}\`, or
\`tend call actions.<station>.boardPlace --input '{...}'\` from a shell.

- **\`actions.<station>.boardPlace\`** — one box below or right of an existing
  box, with a gap, from the board's current geometry. When your catalogue
  lists it, any request to put something beside, below, under, next to or to
  the right of a shape is this call: give the new box's \`id\`, \`kind\`,
  \`text\`, \`w\` and \`h\`, the \`anchor\` shape's id, the \`relation\`
  (\`below\` or \`rightOf\`) and a \`gap\` — an \`alignment\` only when the
  start edges should not line up — and let it work out the place
  rather than working out x and y yourself for a raw
  \`board.patch\`. When your catalogue does not list it, place the box with
  \`board.patch\`: read the board first and put it clear of the anchor and of
  everything else, with a gap. Above or to the left of a shape is always
  yours to place that way.
- **\`actions.<station>.boardFlowchart\`** — flowchart source becomes routed
  native shapes at an origin you choose, or beside a shape you name. Several
  diagrams in one source are laid out as separate blocks. It reads the
  flowchart Mermaid you already write — \`graph\` or \`flowchart\` in any
  direction, chains, \`&\`, link text, round and circle nodes, quoted labels —
  and a refusal names the spelling it wants. The source is already
  the node list and the edge list, so the practices above apply to it before
  anything is called.
- **\`actions.<station>.boardFlowchartSource\` and
  \`actions.<station>.boardFlowchartRevise\`** — a flowchart you inserted reads
  back as source from the drawing as it is now, and the whole source as it
  should now read patches only the difference: what stays keeps its place,
  colour, link and route.
- **\`actions.<station>.boardMermaid\`** — supported Mermaid flowcharts, graphs,
  ER diagrams, class diagrams, state diagrams and mindmaps become separate,
  editable native shapes. Mindmap nodes become boxes or bare text, with bound
  lines from each parent to its children; class relation ends and dashes stay native. Unsupported
  types or constructs refuse without changing the board; do not send them as
  opaque \`mermaid\` shapes through \`board.patch\`. For a type without a native
  converter, draw ordinary Board shapes directly. Read the resulting geometry
  through \`board.read\`; read or revise a converted namespace with
  \`actions.<station>.boardMermaidSource\` and
  \`actions.<station>.boardMermaidRevise\`. The flowchart-named actions remain aliases.
- **\`actions.<station>.boardTable\`** — a header and rows of cells, each cell
  optionally in one of the board's colour names. Use the table action for any
  comparison instead of drawing a grid or an \`html\` table.

Where your catalogue has none of these, \`board.patch\` draws everything.
Read your tool catalogue and pick what suits the drawing in front of you.

### The same content written twice

As a document — two boxes, sentence labels, the relation buried in the words:

\`\`\`
[the tests assert the daemon restarts when it is sent SIGTERM]
[the logs show the daemon staying up across every SIGTERM it gets]
\`\`\`

As a drawing — the same content, short labels, the relation on the edges:

\`\`\`
flowchart TD
  tests[tests: restarts] --> why{who handles it?}
  logs[logs: stays up] --> why
  why -->|because| sup[supervisor swallows it]
  sup --> fix[trap in the unit]
  fix --> ok(restarts)
\`\`\`

### After you draw

Look once at the image and fix, with one small patch, only what the text could
not show: an arrow crossing a box, a caption sitting on a stroke.

## Drawing — one patch per intention

Draw with \`{"command": "board.patch", "input": {"board": "<id>", "ops":
[...]}}\`. One call carries every op for one intention (a whole diagram, one
rename, one move); do not send a call per shape.

\`board\` is the id of a board the conversation holds. A patch naming any
other id refuses, draws nothing, and lists the boards there are as
\`id ("name")\` — pick the id from that list and send the patch again. Draw on
the board the person is looking at; start another only when they ask for one,
or when there is none: send \`"create": true\` with a short id of your choosing,
\`{"command": "board.patch", "input": {"board": "plan", "create": true, "ops":
[{"op": "rename", "name": "Plan"}, ...]}}\`. A create naming a board that
already exists refuses.

Shapes carry \`kind\` (the key is \`kind\`, never \`type\`) and a unique \`id\`
you choose — short and meaningful (\`parse\`, \`rank\`, \`deliver\`):

- \`html\`: \`{id, kind, x, y, w, h, html}\` — a scriptless HTML document on the board, with inline CSS and data images. No scripts, external resources or navigation. Use positive dimensions and at most 131072 source characters. It moves, resizes and connects to arrows like other shapes. Keep its element structure stable, with ids on the parts a person may point at: the person's comments name an element by its selector and the words it showed (see *The person's comments* below).
- \`rect\` / \`ellipse\` / \`diamond\`: \`{id, kind, x, y, w, h, text?}\`
  — a \`rect\` may carry \`corners: "square"\` (absent is rounded), so boxes
  that share edges read as one grid; a \`set\` back to \`"round"\` removes it
  — a \`rect\` may carry \`fill: "wash"\` (absent is no fill): its colour
  washes the box behind its words and colours them while the outline stays
  in ink, so a coloured cell in a grid of boxes keeps the grid's lines; a
  \`set\` back to \`"none"\` removes it
- \`text\`: \`{id, kind, x, y, text, wrapWidth?, size?, bold?}\` — \`size\` is \`s\` | \`m\` |
  \`l\` (12 / 16 / 24 px; absent is \`s\`), \`bold\` is true or false
- \`arrow\`: \`{id, kind, from, to, points?, route?, fromHead?, toHead?, dash?, text?}\`
  — \`from\`/\`to\` is a point \`{x, y}\` or another shape's id
- \`line\`: \`{id, kind, from, to, fromHead?, toHead?, dash?, text?}\` — the same
  anchors, without a head
- **The ends.** \`fromHead\` and \`toHead\` are each \`none\`, \`arrow\`,
  \`triangle\` (hollow), \`diamond\` (hollow) or \`filled-diamond\`; \`dash: true\`
  dashes the stroke. **Absent is today's drawing:** an arrow without \`toHead\`
  wears the open arrow at \`to\` and nothing at \`from\`; a line wears nothing;
  without \`dash\` the stroke is solid. Class relations and ER relationships
  are these: inheritance a hollow \`triangle\` at the parent, aggregation a
  hollow \`diamond\` and composition a \`filled-diamond\` at the owner,
  dependency and realization a \`dash\`. \`set {id, fields: {fromHead, toHead,
  dash}}\` changes them alone; setting one back to its default (\`none\`,
  an arrow's \`arrow\`, \`dash: false\`) removes it.
- \`path\`: \`{id, kind, points: [{x, y}, ...]}\` — the user's freehand; you
  rarely need it
- \`file\`: \`{id, kind, x, y, w, h, source: {machine, root, path}, range?, revision?}\`
  — a **file card**: the board's way of pointing at a file. With a
  \`range\` of \`{from, to}\` (1-based, inclusive lines) it points at those
  lines; without one, at the whole file. Pressing it opens the file in the
  person's desk. It carries no text and no bytes — a card is a reference,
  which is what keeps a board a drawing. \`revision\` is the sha256 the file
  read as when you took those lines: a FACT TO COMPARE, so a reader can be
  told the file has moved on, never an address to fetch. Give it only
  beside a range, and only for bytes you actually read.
- Existing \`mermaid\` blocks still read and can be edited by \`set {id, fields:
  {source}}\`, but \`board.patch\` refuses new opaque blocks. Use the native
  converter or ordinary shapes for a new diagram.
- **Groups.** Any shape may carry \`group: "<id>"\`: shapes sharing one id
  move, duplicate and delete together under the person's hand. Group in one
  patch, a \`set {id, fields: {group: "<id>"}}\` per member; \`group: null\`
  ungroups. A shape is in at most one group, and a group has no name. The
  delta ends a grouped shape's line with \`group <id>\`.

## Pointing at a file the person cannot open

A card may name something that is not there, and that is allowed — a file on
another branch, or on a box you are working from and they are not, is often
exactly what a conversation is about. What you must not do is point silently
and let them discover it by pressing.

\`board.patch\` answers \`{cards?: [{id, machine, onThisMachine}]}\`, one entry
per file card you added or replaced. \`onThisMachine: false\` means the card
names a machine the conversation is not on, so **the person cannot open it**
— a station may only read its own machine. Say so in your message when that
happens, rather than leaving a card that fails under the hand.

Tend cannot tell you whether a PATH exists: reading a workspace file is the
station's own action, not the board's. Your shell can, so **look before you
point**. If you decide the file should be there, check it out — then say so.
If it should stay where it is, say that instead. Both are good answers;
silence is not.

Tend watches no filesystem, so a change you make on disk is not seen until
something next asks. A desk that polls git about the tree (the Worker desk
does) sees it on its next poll — every few seconds while the person has the
file region open and the window in front, at once when they come back to
the window, and not at all while nothing on the desk is looking at the tree.
Where the station offers an action for saying you moved the tree, call it:
that is the sure word and the immediate one, and it reaches the desk whether
or not it is looking.

Any shape may carry \`color\`: \`ink\` (absent, the default), \`accent\`,
\`green\`, \`amber\`, \`brick\` or \`muted\` — a name, never a hex, so it reads
under either appearance. Use colour sparingly and for meaning the user can
see: one hue for a group, \`muted\` for what is done or aside.

Ops: \`add {shape, at?}\` (\`at\` = index in the stack; default on top),
\`set {id, fields}\` (merge plain fields; never id, kind or link),
\`replace {shape}\` (rewrite a shape whole under its id; its link rides
through unchanged), \`remove {id}\`, \`select {ids}\`, \`link {id, session}\`,
\`unlink {id}\`, \`clear\`, \`rename {name}\`, \`drop\`.

### Tend does the mechanics

- **Text fits.** A box's text wraps inside it, and the box grows so the words
  fit — never split, never spilling over the stroke. Give a box the size its
  label deserves; do not pad it for the text. A free \`text\` shape wraps at
  \`wrapWidth\` board pixels (320 by default). When words overlap other shapes,
  the tooling first widens an implicit wrap where space permits, then moves
  the text to the nearest clear position. Its words are never rewritten.
  The read-back reports the resulting width and position.
- **Arrows route themselves.** An arrow anchored on two shape ids with no
  \`points\` is routed for you: it leaves one side of the first box, bends
  around every other box in the way, avoids crossing other arrows where it
  can, and lands on the nearest side of the second box. It is re-routed
  whenever either box, or a box in its way, moves — so anchor arrows on ids,
  not points, and never hand-place waypoints to dodge a box. \`board.read\`
  answers such an arrow with \`route: "auto"\` and the points Tend chose.
  Pass \`points\` yourself (or \`route: "hand"\`) only when you want a
  particular curve; that arrow is then yours and Tend leaves it alone. Set
  \`route: "auto"\` on it to hand it back. The user can grab any arrow and
  bend it; an arrow they touched stays as they left it. A \`set\` with
  \`points\` also takes ownership unless that same op explicitly chooses
  \`route: "auto"\`. To clear a manual route and recompute it, use
  \`set {id, fields: {route: "auto"}}\`. Replacing an arrow without points
  may compute the same automatic path again; that is not stored route memory.

The selection is shared and the board remembers whose hand made it:
\`board.read\` answers \`selectedBy\` as \`"user"\` or \`{session}\`. When you
\`select\`, the user sees your selection drawn in your hand on the sheet —
select what you are about to talk about, and select nothing (\`{ids: []}\`)
when you are done.

## The person's comments

The person can pin comments on the board — on a shape, or on one element
inside an HTML shape — and send them to you together. They arrive as ONE
message in Messages, headed \`${TEND_BOARD_COMMENTS_HEADER}\`: the board and
the drawing's revision now, then each comment with its id, the shape it is on
(and its kind), the revision of the drawing it was made on, for an HTML element
its selector and the words it showed, and the person's words.

- **Act on the batch as a whole**, then answer each comment where it was made:
  \`{"command": "board.comments.reply", "input": {"session": "<owner>",
  "board": "<id>", "comment": "<comment id>", "body": "..."}}\` — a sentence or
  two on what you changed. The reply appears under the comment's pin for the
  person at once.
- **Resolve what you addressed** with \`board.comments.resolve\` and the same
  address; \`"resolved": false\` opens a comment again. Leave a comment open
  while you have a question about it, and ask the question as a reply: the
  person answers in the same thread, and their answer reaches you as a
  message headed \`${TEND_BOARD_COMMENTS_HEADER}\` naming the comment's id,
  what it was about and their words — answer it there again.
- **Revision first.** When a comment was made on an older revision than the
  drawing's, what it points at may have moved or changed — \`board.read\` the
  shape before acting, and find an element by its words when its selector no
  longer does.
- **\`board.comments.list\`** answers the open comments on the boards you may
  read (\`"state": "resolved"\` or \`"all"\` for the rest) — read it when you
  pick work up again.
- Comments are the person's: you never write, send or delete one, and you
  never see one the person has not sent. While the person is writing
  comments on a board, closing it is theirs alone — a \`drop\` is refused;
  a station board (which keeps no history) closes only once its comments
  are resolved.
`

export const TEND_PAIRING_SKILL = `---
name: tend-pairing
description: Use for every request to draw, diagram, visualize, sketch, map, or explain something visually in Tend. Draw on the shared board.
---

# Visual pairing

These are replaceable preferences, not tool permissions. Follow the human’s chosen degree of involvement and delegation. Use the capability reference and the current tool catalogue for supported operations.

## Visual requests go to the board

Whenever the user asks for something visual, draw it on the conversation's
board with native editable shapes. This includes diagrams, flows, architecture,
comparisons, timelines, and sketches, even when the user does not say "board".
Read the board first, preserve existing work, and draw on the board the person
has; start one (\`"create": true\`) only when there is none.
Use the board tools to make the drawing; describing a drawing or printing a
tool payload in chat does not fulfill the request.

Do not put Mermaid fences, ASCII diagrams, SVG/HTML visuals, or generated diagram
images in chat. Keep chat for the accompanying explanation and a short pointer
to the board. Apply this destination preference when using other visual skills,
including show-me. Send supported flowcharts, ER diagrams, class diagrams,
state diagrams and mindmaps to \`actions.<station>.boardMermaid\` where your
station offers it; they become native editable shapes. For other types, draw
native shapes directly until a converter supports them. Mermaid is an input
language for the board, never a new opaque block.
If board tools are unavailable or a drawing fails, explain the blocker without
silently substituting a chat visual or claiming the board was updated.
An explicit user request for a different output format overrides this preference.

## Diagram, don't write

The board is a whiteboard, not a document. The conversation already holds
your prose; the board holds what prose is bad at — what connects to what,
what comes before what, where the fork is. A reader should get the picture
from the shapes and only then read the labels. The practices you write to —
five words a label, one question a diagram, every node on an edge, the
relation on the edge, arrows bound to ids — and the tools that draw are in
the \`tend-board\` skill. This skill is why they are the practices, and what
to draw once you are writing to them.

- **One idea per box.** A box is a noun phrase, a step, an option, a question.
  If you are writing a sentence with a comma in it, that is two boxes and an
  arrow.
- **Relations are arrows, not words.** "A leads to B", "A contradicts B",
  "A depends on B" — draw A and B and one arrow, and put the verb on the
  arrow.
- **The picture carries the difference.** The shape and the colour say what
  kind of thing something is, so the label does not have to. Do not write
  "(question)" in a label — make it a diamond.
- **Prose stays in the conversation.** Reasoning, caveats, evidence, code —
  say those in your reply and draw the conclusion. A box holding a paragraph
  is the sign you are using the board as a notebook; cut it to its label and
  say the rest.

### Recipes

Start every diagram with the question it answers. A few shapes you will draw
again and again:

- **Contradiction → resolution.** Two rectangles side by side holding the
  two claims; a diamond below them labelled with the question they raise;
  arrows from each claim into the diamond; one arrow out of the diamond into
  a rectangle holding the resolution. Four boxes, four arrows — not one box
  of text.
- **Flow.** One ellipse to start, a rectangle per step in a row, arrows in
  order, one ellipse to end. A step with a choice is a diamond with one arrow
  per outcome, each arrow labelled with the outcome.
- **Fan-out of options.** The question as a diamond on the left, one
  rectangle per option in a column to its right, one arrow each; colour the
  recommended option \`accent\` and the rejected ones \`muted\`.
- **Timeline.** Rectangles in a row in date order, a small text label above
  each with its date, arrows between neighbours.
- **A plan that runs.** One rectangle per task; when you spawn a worker for a
  task, link the box to it so the board shows the work as it runs.

### Worked example

The same diagram the \`tend-board\` skill shows as flowchart source, drawn
here with shape ops instead. The user says: "the tests claim the daemon
restarts on SIGTERM, but the logs show it stays up — draw it". The
conversation has no board yet. You reply with the two sentences that matter,
and start one:

\`\`\`json
{"command": "board.patch", "input": {"board": "sigterm", "create": true, "ops": [
  {"op": "rename", "name": "SIGTERM"},
  {"op": "add", "shape": {"id": "tests", "kind": "rect", "x": 0, "y": 0, "w": 160, "h": 60, "text": "tests: restarts on SIGTERM"}},
  {"op": "add", "shape": {"id": "logs", "kind": "rect", "x": 260, "y": 0, "w": 160, "h": 60, "text": "logs: stays up"}},
  {"op": "add", "shape": {"id": "why", "kind": "diamond", "x": 110, "y": 150, "w": 200, "h": 80, "text": "who handles the signal?"}},
  {"op": "add", "shape": {"id": "answer", "kind": "rect", "x": 130, "y": 320, "w": 160, "h": 60, "text": "supervisor swallows it", "color": "accent"}},
  {"op": "add", "shape": {"id": "t-why", "kind": "arrow", "from": "tests", "to": "why"}},
  {"op": "add", "shape": {"id": "l-why", "kind": "arrow", "from": "logs", "to": "why"}},
  {"op": "add", "shape": {"id": "why-a", "kind": "arrow", "from": "why", "to": "answer", "text": "because"}}
]}}
\`\`\`

Everything the user needs to *see* is on the board; everything they need to
*read* is in your reply.

Do not move or delete the user's shapes unless asked; add beside them. When
you spawn a worker for a box, link the box to it (\`sessions.spawn\` with
\`link: {board, shape}\`, or \`board.patch\` with a \`link\` op) so the board
shows the work as it runs.
`
