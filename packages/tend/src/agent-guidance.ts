export const TEND_SKILL_NAME = "tend"
export const TEND_PAGES_SKILL_NAME = "tend-pages"
export const TEND_BOARD_DELTA_HEADER = "[tend board]"
export const TEND_BOARD_COMMENTS_HEADER = "[tend board comments]"

export const TEND_PRESENCE = `# Tend

This conversation is part of Tend, the shared workspace for the person and
their agents. Use the Tend MCP server for Tend operations. Discover available
operations from its catalogue; scope and inputs vary by session.
Use codemode when available to gather, transform, and publish through these tools.
If tools are deferred behind codemode, discover Tend there and call the exact
tools member it lists. The Tend server name is not a callable tool.
`

/** Short, general guidance for agents working inside a Tend session. */
export const TEND_SKILL = `---
name: ${TEND_SKILL_NAME}
description: Work with the person and their sessions through Tend's MCP. Read when a conversation is running in Tend.
---

# Tend

Tend is the shared workspace for this conversation. Use the Tend MCP server
for every Tend operation. Start by inspecting its available tools and their
descriptions; the catalogue is scoped to this session and is the source of
truth for names, inputs, and capabilities. Do not use another interface to
reach Tend or invent an unavailable operation. A refusal explains the limit;
relay it and continue within the tools offered. Use the current toolset;
an earlier transcript's tool names or schemas may no longer be available.

When your program offers codemode, discover tools inside it. Pi exposes Tend
operations as deferred tools named mcp__tend__..., even when their declarations
are absent from the initial tool list. Start with a discovery script:

\`\`\`js
text(await describeNamespace("tend"));
text(await searchTools("read my messages", { namespace: "tend" }));
\`\`\`

Search for the operation you need, then read its description and argument
schema with \`text(await describeTool(name))\`. Call the exact returned member
with \`await tools[name](args)\`. For example, sessions.messages is exposed in
Pi as \`await tools.mcp__tend__sessions_messages({})\`. Each station action is
also its own tool. Pass that tool's arguments directly, never a
\`{ command, input }\` wrapper. There is no generic \`tools.tend\` dispatcher.
Other programs may expose MCP tools directly; use the names they actually list.

Use a small codemode script to gather, transform, and publish one coherent
piece of work. Gather facts from Tend and other discovered tools, join or
filter them in JavaScript, then publish through the catalogue's tools.
Pass returned IDs into subsequent calls instead of copying them between turns.
Station actions supply the station's own behavior; discover and call them
without guessing workflow rules. Each call keeps its ordinary session scope.

Await every call and inspect its result. MCP results carry
\`content\`, optional \`structuredContent\`, and \`isError\`; a resolved result
with \`isError: true\` is a refusal, not success. Stop dependent calls and relay
the refusal. Use \`image(block)\` for an image block in \`content\`.

Run independent reads together with \`Promise.allSettled\` and inspect every
outcome. Keep dependent calls and writes sequential: read, compute, await the
write, check its result, then continue. Use \`text(...)\` to return facts needed for the
next decision, with IDs, revisions and cursors; keep every error visible.
After discovering and inspecting both reads, this Pi script gives an overview:

\`\`\`js
const reads = [
  ["messages", () => tools.mcp__tend__sessions_messages({})],
  ["boards", () => tools.mcp__tend__board_read({})],
];
const results = await Promise.allSettled(reads.map(async ([name, run]) => {
  const result = await run();
  if (result.isError) return { name, refused: result.content };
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

The message count is this page's size; its revision is the continuation cursor.
Read full messages or board geometry when the task needs them. Keep fanout
and cursor loops bounded; use an offered wait operation instead of busy polling.
In Pi, store/load can keep small IDs and cursors between scripts; re-read
current state before acting on saved values. Store is scratch data, not authority.

If codemode says a tools member does not exist, re-run discovery and inspect
the returned name and schema; do not retry the guessed name or switch to a
remembered interface. "No tool calls" means that script made no Tend change.
A script is not a transaction. A later failure can leave earlier writes
committed: inspect its call details and the current state before retrying,
rather than replaying the batch.

Collaborate in the conversation and leave durable work visible in Tend when
useful. Before changing shared state, read its current state, identify the
person's intent, and preserve work you did not create. Report what you changed
and what remains uncertain.

The board is a shared drawing. Start with any [tend board]
block and its selection, then read the board when you need its full current
state. Edit the board the person is working on; create one only when asked or
when none exists. Use its current id and revision. Group related shape edits
in one board.patch and set expectedRevision from the read; on a mismatch,
re-read and recompute the patch. Preserve the person's
shapes unless they ask you to change them. Keep labels brief, put relationships
on edges, and leave discussion and evidence in the conversation. Use the
catalogue to discover board operations and station actions; station actions
vary by session. For a visual request, draw on the board when available and
say plainly if a needed operation is unavailable. Check the result when the
layout is unclear or after a substantial edit.

Draw shapes when the person will move or edit the parts: a flow, a plan, a
sketch of at most a dozen boxes. For anything with layout, code beside a
diagram, a mockup, or several items that each need detail, write pages:
read the ${TEND_PAGES_SKILL_NAME} skill before you draw or write one.

Board comments belong to the person. On a [tend board comments]
message, read the named comments, re-check a shape if the comment's revision
is stale, reply under each comment with what you changed, and resolve it only
when addressed. Never create or remove the person's comments.\n`


/** How to write pages and lay out a board of them; loaded when an agent is about to draw one. */
export const TEND_PAGES_SKILL = `---
name: ${TEND_PAGES_SKILL_NAME}
description: Write HTML pages on a Tend board and lay out a board of them. Read before you add or revise an html shape, or before you explain several items on a board.
---

# Pages on a Tend board

A page is an html shape on the board: \`{id, kind: "html", x, y, w, h, html}\`,
added with board.patch \`add\` and revised with \`set\` of its \`html\` field. The
person reads it in place, selects and copies its text, and comments on its
elements. board.patch's description lists every detail; this is how to use them.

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
page on it), or link a box with board.patch \`link {id, to}\`. Never write where
something is in words when a link can take the person there.

A conversation holds a limited number of boards and bytes. At a cap, do what
the refusal says; do not close boards to make room or split work across
conversations.

## What a page looks like

Visual first, words second. Keep prose to captions and judgments; discussion
stays in the conversation.

- Diagrams: Mermaid source in \`<pre class="mermaid">\` (drawn in place, in the
  person's theme) or inline SVG. A diagram is shrunk to the page's width, so a
  left-to-right flow of more than five boxes ends up with words too small to
  read: run it top-down (\`flowchart TD\`) or split it.
- Code: \`<pre>\` with the exact lines and their \`file:line\`.
- Before and after: \`<div class="tend-pair">\` with children carrying
  \`data-label="Before"\` and \`data-label="After"\`.
- State at a glance: \`<span class="tend-chip is-good|is-warn|is-bad">\`.
- A judgment that matters: \`<div class="tend-callout is-warn">\`.
- Tables: \`<table class="tend-table">\`; cards side by side: \`tend-grid\`.

The page stylesheet already gives the page its margins and colours these from
the person's light or dark theme. Write only the CSS a page needs beyond them;
never set page-wide margins, colours or fonts. Avoid CSS filters and heavy shadows: they make large boards
slow to draw.

A short page, whole:

\`\`\`html
<title>#3806 · throttle fix</title>
<h1 id="title">#3806 · Gru verifies CodeRabbit evidence</h1>
<p><span class="tend-chip is-good" id="tests">Tests 338/338</span>
   <span class="tend-chip is-warn" id="threads">10 threads open</span></p>
<div class="tend-callout is-warn" id="judgment"><strong>Judgment.</strong>
  The throttle is fixed, but its map is still read from the module, so tests cannot pin it.</div>
<pre class="mermaid" id="flow">flowchart LR
  review[Review event] --> gate{Throttle?}
  gate -->|over limit| drop[Drop]
  gate -->|ok| verify[Verify evidence]
</pre>
<div class="tend-pair" id="change">
  <div data-label="Before"><pre>const limit = THROTTLE[repo]</pre></div>
  <div data-label="After"><pre>const limit = throttle.of(repo)</pre></div>
</div>
\`\`\`

## Limits

- A page is static: scripts, event handlers, links, forms, remote images and
  fonts and \`@import\` are removed. board.patch answers with what a page lost
  (\`pages\`); fix those in the same page. Embed images and fonts as \`data:\`
  URIs or draw them in SVG.
- Tend draws a page as tall as its content at the width you give. Choose the
  width (720–1100 for reading); \`h\` only frames it at first. Never measure
  or guess pixel heights, and never split one page into several to fit.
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
