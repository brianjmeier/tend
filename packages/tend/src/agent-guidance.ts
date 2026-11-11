export const TEND_SKILL_NAME = "tend"
export const TEND_PAGES_SKILL_NAME = "tend-pages"
export const TEND_BOARD_DELTA_HEADER = "[tend board]"
export const TEND_BOARD_COMMENTS_HEADER = "[tend board comments]"

export const GIVE_FILES = "To give the person a file (a sheet, a screenshot, a video), call files.give with its path; it downloads to their computer by itself. Whenever you would point the person at a file you made or a path on your machine, give it with files.give instead: the person is not on your machine. Never ask them to scp or drag a path."

export const TEND_PRESENCE = `# Tend

This conversation is part of Tend, the shared workspace for the person and
their agents. Use the Tend MCP server for Tend operations. Discover available
operations from its catalogue; scope and inputs vary by session.
Repeating Tend work? Save it once with code.save and rerun it by name with code.run.
To hand the person text to paste (a query, a command, a draft), put it alone in
one fenced block; the chat gives it a Copy press.
${GIVE_FILES}
`

/** A program's code mode: the one tool the model writes a program into, and
 *  how such a program finds Tend's tools, calls them and gives back an answer. */
export type CodeMode = {
  readonly kind: "codeMode"
  readonly tool: string
  readonly section: string
}

/** A program without a code mode: its model calls each of Tend's tools itself. */
export type DirectCalls = {
  readonly kind: "direct"
  readonly section: string
}

/** How a program's model reaches Tend's tools, and the skill section that says so. */
export type ToolDialect = CodeMode | DirectCalls

const CATALOGUE = `Use the Tend MCP server for Tend operations. Its catalogue is the source of
truth for the current toolset, names, arguments and session scope.`

const STATION_ACTIONS = `Each station action is its own tool; pass arguments
directly, never a \`{ command, input }\` wrapper. There is no generic dispatcher.`

const BOUNDED = "Keep cursor loops and fanout bounded; use waits instead of busy polling."

const NOT_A_TRANSACTION = `Several calls are not a transaction: earlier writes may have committed before a
failure. Inspect current state before retrying. Read before changing shared
state and preserve work you did not create. Report changes and uncertainties.`

const SAVE_CODE = `When you will make the same Tend calls again (a page you redraw, a gather you
repeat), save them once and rerun them by name instead of resending them:
\`code.save {name: "todo-page", kind: "program", source: "async (tools, args) => { … }"}\`,
then \`code.run {name: "todo-page", args: {…}}\` each time. Saved code reaches only
Tend's tools; each call returns \`{result, isError, text}\` and is judged as your
own call. It runs the same on every program and survives a switch. A run is cut
after 128 calls to Tend or a minute, and that minute includes the time each call
waits to be judged: up to 45 s for a checker's verdict.`

const codeModeRule = (tool: string): string => `When work takes several tool calls, Tend's or any other, and \`${tool}\` is
offered, make them in one \`${tool}\` program and return only what you need.
Call a tool directly for one or two calls, or when you must judge each result
yourself.`

const codeModeOf = (tool: string, sectionOf: (rule: string) => string): CodeMode =>
  Object.freeze({ kind: "codeMode", tool, section: sectionOf(codeModeRule(tool)) })

export const PI_CODE_MODE = codeModeOf("codemode", rule => `${CATALOGUE} Discover
inside codemode when offered; Pi has deferred tools even when they are absent
from the initial list. Start with:

\`\`\`js
text(await describeNamespace("tend"));
text(await searchTools("read my messages", { namespace: "tend" }));
\`\`\`

Read the schema with \`text(await describeTool(name))\`, then await
\`tools[name](args)\`. ${STATION_ACTIONS}
Use the exact discovered member, such as \`tools.mcp__tend__sessions_messages({})\`.
The Tend server name is not a callable tool.

${rule}

Use codemode to gather, transform, and publish coherent work. Await every call
and inspect content, structuredContent and isError: a resolved refusal is a
failure, its words in structuredContent.refused. Stop dependent calls and relay it. Return images with image(block).
Run independent reads with Promise.allSettled and inspect every outcome;
keep dependent calls and writes sequential. After discovering both reads:

\`\`\`js
const reads = [
  ["messages", () => tools.mcp__tend__sessions_messages({})],
  ["boards", () => tools.mcp__tend__board_read({})],
];
const results = await Promise.allSettled(reads.map(async ([name, run]) => {
  const result = await run();
  if (result.isError) return { name, refused: result.structuredContent.refused };
  const data = result.structuredContent;
  if (data === undefined) return { name, content: result.content };
  return name === "messages"
    ? { name, revision: data.nextRevision, count: data.messages.length }
    : { name, boards: Object.entries(data.boards).map(([id, board]) => ({
        id, name: board.name, revision: board.revision, shapeCount: board.shapes.length,
      })) };
}));
results.forEach((result, i) => text(result.status === "fulfilled"
  ? result.value : { name: reads[i][0], error: String(result.reason) }));
\`\`\`

${BOUNDED}
In Pi, store/load keeps scratch IDs and cursors; re-read before acting.
If a member is missing, discover again. "No tool calls" means no Tend change.
${NOT_A_TRANSACTION}`)

export const CLAUDE_CODE_MODE = codeModeOf("mcp__codemode__run", rule => `${CATALOGUE} Each
operation is a tool named \`mcp__tend__\` and its name with dots as underscores:
\`sessions.messages\` is \`mcp__tend__sessions_messages\`. They may wait behind
tool search. ${STATION_ACTIONS}

${rule}

Inside a program, \`await listTools()\` lists what it can call and
\`await tool(name, args)\` calls one, resolving \`{ text, result, isError }\`.
A Tend answer's \`text\` is its JSON; \`isError: true\` is a refusal: stop
dependent calls and relay it. A call the permission gate refuses throws
\`ToolDenied\`. Run independent reads with Promise.allSettled and inspect every
outcome; keep dependent calls and writes sequential. Messages and boards in
one program:

\`\`\`js
const reads = [
  ["messages", () => tool("mcp__tend__sessions_messages", {})],
  ["boards", () => tool("mcp__tend__board_read", {})],
];
const results = await Promise.allSettled(reads.map(async ([name, run]) => {
  const answer = await run();
  if (answer.isError) return { name, refused: answer.text };
  const data = JSON.parse(answer.text);
  return name === "messages"
    ? { name, revision: data.nextRevision, count: data.messages.length }
    : { name, boards: Object.entries(data.boards).map(([id, board]) => ({
        id, name: board.name, revision: board.revision, shapeCount: board.shapes.length,
      })) };
}));
return results.map((result, i) => result.status === "fulfilled"
  ? result.value : { name: reads[i][0], error: String(result.reason) });
\`\`\`

${BOUNDED}
${NOT_A_TRANSACTION}`)

export const DIRECT_CALLS: DirectCalls = Object.freeze({ kind: "direct", section: `${CATALOGUE} Each
operation is its own tool on that server; it may wait behind tool search.
${STATION_ACTIONS}

Read every answer: a refusal is a failure. Stop dependent calls and relay it.
Make independent reads together; keep dependent calls and writes sequential.

${BOUNDED}
${NOT_A_TRANSACTION}` })

/** The presence a program's launch carries: Tend's, then its code mode's rule when it has one. */
export const presenceFor = (dialect: ToolDialect): string => dialect.kind === "codeMode"
  ? `${TEND_PRESENCE}
${codeModeRule(dialect.tool)}
`
  : TEND_PRESENCE

/** Pi's presence: Tend's, then the one tool that holds Tend's catalogue, named for models that reach for another. */
export const PI_PRESENCE = `${presenceFor(PI_CODE_MODE)}
Tend's actions (and other MCP servers) are in the \`codemode\` tool: start with
describeNamespace("tend"). \`tool_code\` does not reach them.
`

/** Claude Code's presence: Tend's, then where its tool search may hold Tend's tools. */
export const claudeCodePresenceFor = (dialect: ToolDialect): string => `${presenceFor(dialect)}
Tend's tools are named \`mcp__tend__…\` and may wait behind tool search: search
for "tend" before concluding a Tend action is missing.
`

const BOARD_PLACE = `To put a shape beside, below or right of another shape or a page, call
your station's boardPlace (actions.<station>.boardPlace; search 'boardPlace'
if tools wait behind tool search). Use board.patch x and y for the first shape
on an empty area and for shapes anchored inside a page's figure.`

/** Tend's skill, in the program's dialect. */
export const tendSkillFor = (dialect: ToolDialect): string => `---
name: ${TEND_SKILL_NAME}
description: Work with the person and their sessions through Tend's MCP. Read when a conversation is running in Tend.
---

# Tend

${dialect.section}

${SAVE_CODE}

Read any [tend board] block and selection, then board.read as needed.
Use the person's current board; create only when asked or none exists.
Group edits in one board.patch with expectedRevision; on mismatch, re-read
and recompute. Preserve the person's shapes. Discover station actions from
the catalogue, and check substantial or unclear layouts.

${BOARD_PLACE}

Draw shapes when the person will move or edit the parts: a flow, a plan, a
sketch of at most a dozen boxes. For anything with layout, code beside a
diagram, a mockup, or several items that each need detail, write pages:
read the ${TEND_PAGES_SKILL_NAME} skill before you draw or write one.

## Asking the person

Every decision you need from the person goes on the board with sessions.ask,
never in chat and never through your program's own ask tool. The person
answers all their questions in one place, later; by then you may have
forgotten what you knew, so the ask must carry it.

- Don't stop. Use waits: false with the assumption you go ahead on; waits:
  true only when you truly cannot go on, then end your turn. Elapsed time is
  never an answer.
- context says what you were doing and what you have already done.
- reliesOn names the work you build on the assumption: files, PRs, slices,
  spec ids. Ask again with it current as you build more on it.
- Gather your open decisions into one ask, the recommended option first.
  Write the full reasoning in each consequence; line breaks are fine.
- When the [tend answer] message arrives, recheck each item it lists, redo
  what the answer changes, and say what changed.
- When the person answers your question in chat, close it with
  sessions.withdrawAsk and answeredElsewhere.

\`\`\`text
{"context": "Writing the retry slice of THE-12; slice 1 (the queue) is done.",
 "questions": [{"question": "Retry failed sends how often?", "options": [
   {"label": "3 times", "consequence": "Gives up within a minute"},
   {"label": "Until it succeeds", "consequence": "Can loop on a bad address"}]}],
 "waits": false, "assumption": "3 times",
 "reliesOn": ["src/retry.ts", "slice 2 tests", "PR #41"]}
\`\`\`

Board comments belong to the person. On a [tend board comments]
message, read the named comments, re-check a shape if the comment's revision
is stale, reply under each comment with what you changed, and resolve it only
when addressed. Never create or remove the person's comments.\n`

export const TEND_SKILL = tendSkillFor(PI_CODE_MODE)


export const TEND_PAGES_SKILL = `---
name: ${TEND_PAGES_SKILL_NAME}
description: Write HTML pages on a Tend board and lay out a board of them. Read before you add or revise an html shape, or before you explain several items on a board.
---

# Pages on a Tend board

A page is an html shape on the board: \`{id, kind: "html", x, y, w, h, html}\`,
added with board.patch \`add\` and revised with \`set\` of its \`html\` field. The
person reads it in place, selects and copies its text, and comments on its
elements. board.patch's description lists every detail; this is how to use them.

${BOARD_PLACE}

## Shapes or a page

Draw native shapes when the person will move or edit the parts: a flow, a
plan, a quick sketch, a diagram of at most a dozen boxes. Write a page when any
one of these holds:

- the parts need layout or typography a shape cannot give;
- a diagram needs code or notes beside it;
- it is a mockup or a static prototype;
- several items each need detail: write one page per item and an index page.

## One board per piece of work

Put a piece of work on one board: an index page first, then one page per item
beside it, left to right, never stacked one under another. The index lists
every item with its one-line verdict and a link to its page. Link a page
element to another board with \`data-board-link="<board>"\` plus
\`data-board-session\` or \`data-board-station\` (and \`data-board-shape\` for one
page on it), or \`data-board-session="<id>"\` alone to open that session, or
link a box with board.patch \`link {id, to}\`. Never write where
something is in words when a link can take the person there.

To show the person something on a board, a whole doc or one part of it, call
sessions.reveal with {board, shape} or {board, shape, element}. Tend opens the
board and frames it; do not describe where it is in words.

A conversation holds a limited number of boards and bytes. At a cap, do what
the refusal says; do not close boards to make room or split work across
conversations.

## What a doc looks like

Use a reading column and one accent. The title states the finding. The
stylesheet centres about 680 px of content inside the page, sets the heading
scale, wraps code and fills the column with tables. Use a 744 px page for that
column and its margins; a narrower page wraps inside it. The column is the page's
\`body\`: write \`body{max-width:960px}\` for a wider one or \`body{max-width:none}\` to
fill a wide page. Prose carries
the reasoning; diagrams show relationships. Keep paragraphs short and give each
section a useful heading. The quiet metadata line is \`tend-meta\`.

- Code: \`<pre>\` with exact lines and their \`file:line\`.
- Before and after: \`tend-pair\`, children with \`data-label="Before"\` and \`data-label="After"\`.
- State: \`tend-chip is-good|is-warn|is-bad\`.
- A finding to act on: \`tend-callout\`.
- Tables: \`tend-table\`; independent cards: \`tend-grid\`.
- Status tables: \`tend-table is-fixed\` (below).
- Things the person must do, in order: \`tend-flow\` (below).

Use ink for most of a drawing and one accent for the finding or next step.
The person's theme supplies colours. Write only CSS needed beyond the kit;
your CSS wins. Avoid CSS filters and heavy shadows: they slow large boards.

## Status tables and action flows

A status table keeps every row one line. Write
\`<table class="tend-table is-fixed">\` with at most five columns and one short
phrase per cell; size a short column with \`<th data-width="s">\` (widths
xs|s|m|l, unsized columns share the rest). A cell too long for its column ends
in an ellipsis; when a cell needs two lines, wrap its text in
\`<div class="tend-clamp">\`. Anything longer does not belong in the table: put
the detail on a linked page and link the row to it.

An ordered path of actions the person follows is a flow, not a bullet list:

\`\`\`html
<div class="tend-flow">
  <ol class="tend-lane" data-label="Now">
    <li class="tend-step">
      <p data-field="action">Approve the retry policy</p>
      <p data-field="why">Two checks fail on both runners.</p>
      <p data-field="say">"Ship the policy; keep the throttle failure visible."</p>
      <p data-field="unblocks">The release branch</p>
    </li>
  </ol>
  <ol class="tend-lane" data-label="Later">…</ol>
</div>
\`\`\`

Lanes sit side by side on a wide page and stack on a narrow one; steps are
numbered and joined for you. Each step has an \`action\` and may add \`why\`,
the words to \`say\`, and what it \`unblocks\`, in that order. Do not write your
own table or step CSS: the kit's classes keep every page alike.

## Draw diagrams in the doc

Give each heading, caption, label and table cell the person may fix its own
stable id, with only text inside it. The person double-clicks a leaf label to
edit it; Enter saves, Shift-Enter adds a line and Escape cancels. Treat the
[tend board comments] batch as feedback on the doc: edited entries name the
selector and its before/after words; marked entries name the drawn shape,
element selector and quoted text. Read, reply and resolve by comment id.

A diagram's default is a region containing editable board shapes. Write
\`<figure class="tend-board" id="flow"><figcaption>Events reach one gate.</figcaption></figure>\`
in the page, then add its shapes in the same board.patch. Give each shape
\`anchor: {page: "doc", element: "flow"}\`. The element is an id without #;
x and y are offsets from the region's top-left, in page units.

Inside a figure region only, plan within a 680 px column. Start at x: 24,
y: 24, leave 24 px between boxes and 24 px around the drawing. For a three-step flow, start boxes at (24,24),
(240,24), (456,24), each w: 160, h: 56. For longer words or branches, go down:
next row y: 128. The region grows down from the shapes' bounds; do not set or
guess its height. Boxes size to their words; arrows route themselves when
from and to name box ids. Leave arrows without points for automatic routing.

A region keeps the column width. On desktop its drawing keeps its units and
scrolls sideways; a sideways swipe or shift-wheel pans the board after the
region reaches its edge. On a phone Tend shrinks the drawing to fit until its
smallest label would drop below 10.5 px, then scrolls. Keep the same
coordinates; do not author a second scaled diagram.

A doc and a two-step diagram, in one patch:

\`\`\`js
{ board: "review", ops: [
  { op: "add", shape: { id: "doc", kind: "html", x: 0, y: 0, w: 744, h: 300,
    html: '<h1 id="title">One gate keeps retries honest</h1><p class="tend-meta">CI trust · measured across two runners</p><p id="finding">Retry only checks whose failures disagree.</p><figure class="tend-board" id="flow"><figcaption>One decision before every retry.</figcaption></figure>' } },
  { op: "add", shape: { id: "check", kind: "rect", anchor: {page: "doc", element: "flow"}, x: 24, y: 24, w: 160, h: 56, text: "Compare failures" } },
  { op: "add", shape: { id: "retry", kind: "rect", anchor: {page: "doc", element: "flow"}, x: 240, y: 24, w: 160, h: 56, text: "Retry flaky checks", color: "accent", fill: "wash" } },
  { op: "add", shape: { id: "next", kind: "arrow", anchor: {page: "doc", element: "flow"}, from: "check", to: "retry" } }
] }
\`\`\`

Mermaid remains useful for automatic layout: ER schemas, large graphs and
sequences. Put source in \`<pre class="mermaid">\`; use board palette classes
such as \`A:::accent\` where the diagram supports them. Keep its labels readable.

## Limits

- A page is static: scripts, event handlers, links, forms, remote images and
  fonts and \`@import\` are removed. board.patch answers with what a page lost
  (\`pages\`); fix those in the same page. Embed images and fonts as \`data:\`
  URIs or draw them in SVG.
- Tend draws a page as tall as its content at the width you give. Choose the
  width (720–1100 for reading); \`h\` only frames it at first, until the
  person's app stores the drawn height back as \`h\`. Never measure or guess
  pixel heights, and never split one page into several to fit.
- A page holds at most 131072 characters. If one item needs more, it is two
  items: give each its own page and link them from the index.

## Revising and comments

Give every part the person may comment on a stable \`id\`, and keep ids across
revisions. Revise a page with \`set\` of its \`html\` field rather than adding a
new page beside it. A \`[tend board comments]\` message names each element by
selector and quotes its text: read the comment, change that element on the
same page, reply under the comment with what you changed, and resolve it.

## What not to do

- An essay on a page: long paragraphs where a diagram, a pair or a table would show it.
- Height files, placement scripts or page chunks to work around sizing.
- One board per item past the cap, or closing boards to make room.
- A native-shape table standing in for a page, with its links written as text.
- A second page for a revision of the first.
`

const legacySkill = (name: string): string => TEND_SKILL.replace(/^name: tend$/m, `name: ${name}`)
const generalGuidance = TEND_SKILL.replace(/^---\n[\s\S]*?\n---\n/, "").trim()

/** @deprecated Source compatibility for authored configurations; shipped programs load only TEND_SKILL. */
export const TEND_BOARD_SKILL_NAME = "tend-board"
/** @deprecated Use TEND_SKILL. This legacy name carries MCP guidance only. */
export const TEND_BOARD_SKILL = legacySkill(TEND_BOARD_SKILL_NAME)
/** @deprecated Use TEND_SKILL. This legacy name carries MCP guidance only. */
export const TEND_PAIRING_SKILL = legacySkill("tend-pairing")
/** @deprecated Use TEND_PRESENCE. */
export const TEND_CLI_PRESENCE = TEND_PRESENCE
/** @deprecated Use TEND_SKILL. This legacy name carries MCP guidance only. */
export const TEND_CLI_SKILL = legacySkill("tend-cli")
/** @deprecated Use TEND_SKILL. This legacy name carries MCP guidance only. */
export const TEND_CLI_BOARD_SKILL = TEND_BOARD_SKILL
/** @deprecated Use TEND_SKILL; retained as plain Markdown for old authored guidance. */
export const TEND_CLI_GUIDANCE = generalGuidance
/** @deprecated Use TEND_SKILL; retained as plain Markdown for old authored guidance. */
export const TEND_CLI_PAIRING = generalGuidance
