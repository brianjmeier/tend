import type { AgentProgram } from "tend";

import { withSkill } from "./lib/launch-files";

export const boardGuidance = `---
name: board-drawing
description: Use when the user asks for a diagram, flow, map, sketch, visual or board.
---

# A board is a drawing, not a document

Use this before the first patch of any diagram, and again when folding
findings, reviews or status into a board that already exists.

Everything the user needs to *see* goes on the board; everything they need to
*read* goes in chat. A drawing comes out right when it is written right, so
most of the work is in the text you write before you call anything.

## Practices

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
  in chat instead of drawing it.
- **The relation rides the edge, in 1–3 words** — \`then\`, \`blocks\`,
  \`evaluates\`. Never write the relation inside a node.
- **Arrows bind to shape ids, never to points.** An arrow given two ids is
  routed for you and re-routed whenever either box moves; hand-placed points
  are yours to maintain and go stale the moment anything shifts.
- **Place beside, never on top.** Read the board first: a new box goes beside
  an existing one with a gap, and a new diagram goes below or to the right of
  what is already there. Nothing the user drew moves unless they ask.
- **A review finding is a colour or one more node**, never words appended to a
  label that already exists. “F1–F4 folded in” is a chat sentence. A critic's
  card on the board is its linked box with a two-word state (\`sound\`,
  \`2 blockers\`); the report itself stays in mail or chat.
- **One patch per intention.** Fix-ups are a second, small patch.
- **A workflow's stages are a different drawing.** Boxes that become nodes —
  stages a sub-Worker will stand in, defined with \`defineWorkflow\` — follow
  the \`worker-workflows\` skill: stage labels of 1–3 words, no status,
  nothing finished. A status or findings drawing stays outside their frame.

Shape and colour carry the kind so the label does not have to: rectangles are
things and steps, diamonds decisions and open questions, ellipses starts and
ends; \`green\` shipped, \`amber\` open or delta, \`muted\` deferred. A legend is
never needed if colour is used this way. A grouping box (a large rect with no
text) around a lane is fine; its caption is a \`text\` shape at its top-left.

## The tools, and what each is good at

- **\`board.patch\`** — any shape and any change: add, edit a label, colour or
  link, group, remove, select, file cards. It changes a drawing however it came
  to be.
- **\`boardFlowchart\`** — flowchart source becomes routed native shapes.
  Give an origin \`x\`/\`y\`, or an \`anchor\` with a \`relation\` (\`below\` or
  \`rightOf\`), a \`gap\` and an optional \`alignment\`, and the diagram lands
  against a shape that is already there. One source may hold several diagrams:
  every further \`flowchart\` header starts another, laid out as its own block
  below a \`TD\` or \`BT\` block or right of an \`LR\` or \`RL\` one. The source is already the node
  list and the edge list, so the practices above apply to it before anything is
  called.
- **\`boardFlowchartSource\`** — a flowchart you inserted, read back as source
  from the drawing as it is now: nodes, then edges, one header per diagram, and
  beside it what the source has no words for (colours, links, hand routes).
- **\`boardFlowchartRevise\`** — the whole source as it should now read, under
  the same \`namespace\`; only the difference is patched. A node that stays
  keeps the place, colour and link it has and an arrow that stays keeps its
  route; a new node lands beside the nodes that stayed; what the source drops is
  removed. Nothing is stored beside the board — the drawing is the only truth,
  and the source is read from it each time.
- **\`boardMermaid\`** — supported Mermaid flowcharts, graphs, ER diagrams, class diagrams, state diagrams and mindmaps
  become separate editable Board shapes, as \`boardFlowchart\` draws them;
  mindmap nodes become boxes or bare text, with bound lines from each parent
  to its children;
  ER entities are boxes and cardinality relationships are bound lines; class
  relation ends and dashes stay native; state transitions become bound arrows.
  Unsupported types or constructs refuse before changing the board. Draw those
  types with native shapes directly until a converter supports them; do not add an opaque
  Mermaid block through \`board.patch\`. Read the native geometry with
  \`board.read\`, then use \`boardMermaidSource\` and \`boardMermaidRevise\` to read
  or revise native source. The flowchart-named actions remain aliases.
- **\`boardPlace\`** — one box beside an existing one with a gap, from the
  board's current geometry.

Read your tool catalogue and pick what suits the drawing in front of you.

## The same content written twice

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

## After you draw

Look once at the image and fix, with one small patch, only what the text could
not show: an arrow crossing a box, a caption sitting on a stroke.

## Mechanics

The \`tend-board\` skill in your catalogue is the reference for ops, shape
fields, colours, links and file cards. Read the board before changing it,
preserve the user's shapes, and update an existing diagram instead of adding a
duplicate one. Never deliver Mermaid, ASCII, SVG/HTML or generated diagram
images in chat as the visual, including when using other visual skills such as
show-me: supported Mermaid flowcharts, ER diagrams, class diagrams, state
diagrams and mindmaps go through \`boardMermaid\` as native editable shapes.
Draw other types with native shapes directly until a converter
supports them. Do not create a new opaque Mermaid block or place Mermaid in chat.
If drawing fails, say so rather than describing the drawing instead. An
explicit request for another output format overrides this. Drawing does not
authorize additional work.

\`boardPlace\` needs an anchor that exists and is a rectangle, ellipse or
diamond, a new ID that is unused, and a nonnegative gap; placement happens once
and does not bind positions, clear of every shape already on the board.
\`boardFlowchart\` takes the flowchart Mermaid you know: \`flowchart\` or
\`graph\` with \`TD\`, \`TB\`, \`BT\`, \`LR\` or \`RL\`; chains and \`&\`;
\`-->\`, \`-- text -->\`, \`-->|text|\`, and \`---\` for a line; box, round,
stadium, circle, cylinder and decision nodes; quoted labels within the length
limit and without control characters; and a bare ID, labelled with itself.
Ordinary \`%%\` comments are listed in the answer's \`unsaid\`. Dotted and
thick links, Mermaid directives, styling, click and accessibility lines, and
subgraphs refuse before a write; every refusal names the accepted spelling.
Exactly one of \`x\`/\`y\` or \`anchor\`/\`relation\`/\`gap\` is required,
and giving both refuses. Its totals across every diagram in the source are at
most 80 nodes, 120 edges and 32,768 source characters, with labels of 1–120
characters, node IDs of letters, digits, underscores and single hyphens, a
namespace starting with a letter and running to 24 characters, shape IDs of up
to 64 characters (so the namespace and a node ID share what the prefix
leaves), and a board of at most 500 shapes. Shape IDs are \`<namespace>:<index>:node:<id>\` and
\`<namespace>:<index>:edge:<n>\`, where the index is the diagram's position in
the source and the first diagram is \`0\`. Choose an
unused namespace; collisions, duplicate directed edges and any invalid diagram
refuse the whole insertion, which is one additions-only patch. Both actions act
on your own session, so omit session, and use only actions actually present in
your tool catalogue. Neither helper is atomic and \`basedOnRevision\` is
provenance, not a lock: after an uncertain result, read before retrying so you
do not duplicate work. \`boardFlowchartSource\` and \`boardFlowchartRevise\`
take the namespace of an inserted flowchart; they refuse a label they cannot
spell (one holding a quote), a shape under the namespace they did not draw, and an arrow
that does not join two nodes of its diagram — change those with \`board.patch\`.
A revision keyed on node IDs and directed pairs: renaming a node ID in the
source removes the old node and adds a new one.

## Pairing on your own files

The user may pair with you on your own workspace: a desk beside this
conversation shows your checkout's files and an editor over them. To point at a
file, call the \`filesReveal\` action with the path relative to your workspace
root (omit root: your own workspace is the default) and, when it helps, the
start and end line and column and a short note in your own words. A reveal is a
cue, never a jump: it opens nothing, writes nothing and moves nothing; the
person presses Reveal when they want to look. Point at one place at a time — a
new cue replaces the last. When they share lines from the editor, the message
carries a "[tend file]" block: a header line naming the session, machine, root
and path, a line with the lines and the saved revision (or an unsaved draft
over one), the line "reference only — nothing has been written to this file",
and the exact text in a fence. Sharing lines is never an edit: what they want
done with them is whatever they write beside the block. Treat that text as the
truth of the file at that revision; read the file yourself before editing it,
because their editor may hold a newer draft.
`;

export const withBoardGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "board-drawing.md", boardGuidance);
