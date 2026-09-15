import type { AgentProgram } from "tend";

export const boardGuidance = `---
name: board-drawing
description: Use when the user asks for a diagram, flow, map, sketch, visual or board.
---

# A board is a drawing, not a document

Use this before the first patch of any diagram, and again when folding
findings, reviews or status into a board that already exists.

Everything the user needs to *see* goes on the board; everything they need to
*read* goes in chat. A drawing comes out right when it is written right, so
the work is in the text you write before you call anything — not in a check
you run afterwards.

## The flowchart text is the plan

For any diagram of four nodes or more, write a small Mermaid \`flowchart TD\`
or \`flowchart LR\` in chat first — one directed edge per line, plain labels,
no styles, subgraphs or edge chains:

\`\`\`
flowchart LR
  flag[flag] --> cond{slug = x?}
  cond -->|match| px[prototype-x]
  cond -->|no match| py[prototype-y]
  px --> on([ON])
  py --> off([OFF])
\`\`\`

That text **is** the node list and the edge list, and every rule below is a
rule about the text — something you get right while writing it, with no
picture and no geometry. Then hand the source to the \`boardFlowchart\`
action: it lays the source out and inserts native, editable shapes.

## Write to these numbers

- **A node label is a noun phrase or a verb phrase of at most 5 words / 40
  characters.** No sentence, no comma, no parenthesis, no ticket number, no
  “(F3)” tag.
- **A sentence is not a label.** “the supervisor swallows SIGTERM so the
  daemon never restarts” is two nodes and an edge: \`sup[supervisor swallows
  SIGTERM] -->|so| stays[daemon stays up]\`.
- **A diagram answers one question and its title is that question.** A node
  that does not help answer it is not a node.
- **At most 12 nodes.** More than that is two diagrams, split by the question
  each one answers.
- **Every node sits on an edge.** A node you never write on an edge line is a
  note; say it in chat instead of drawing it.
- **The relation rides the edge, in 1–3 words** — \`-->|then|\`,
  \`-->|blocks|\`, \`-->|evaluates|\`. Never write the relation inside a node.
- **A review finding is a colour or one more node**, never words appended to
  a label that already exists. “F1–F4 folded in” is a chat sentence. A
  critic's card on the board is its linked box with a two-word state
  (\`sound\`, \`2 blockers\`); the report itself stays in mail or chat.
- **One patch per diagram.** Fix-ups are a second, small patch.

Shape and colour carry the kind so the label does not have to: rectangles
\`[…]\` are things and steps, diamonds \`{…}\` decisions and open questions,
ellipses \`([…])\` starts and ends; \`green\` shipped, \`amber\` open or delta,
\`muted\` deferred. A legend is never needed if colour is used this way.
Flows run left→right or top→bottom, boxes about 160×60, 80–120 px apart,
one row per stage. A grouping box (a large rect with no text) around a lane is
fine; its caption is a \`text\` shape at its top-left.

## The two ways to draw, and when each applies

\`boardFlowchart\` is the first way and the default for a new diagram: it
forces the node and edge lists, and the layout is done for you. An ordinary
\`board.patch\` (with \`boardPlace\` for one box beside another) is the second
way, and it is the right one for editing the label, colour or link of a shape
that already exists, grouping boxes, linking a box to a session, a drawing of
three nodes or fewer, and anything the flowchart subset refuses — edge
chains, subgraphs, styles, hand-routed arrows. Know both; reach for the first
unless the work is in that list.

## The same content written twice

As a document — two boxes, sentence labels, the relation buried in the words:

\`\`\`
[the tests assert the daemon restarts when it is sent SIGTERM]
[the logs show the daemon staying up across every SIGTERM it gets]
\`\`\`

As a drawing — the same content, six nodes, the relation on the edges:

\`\`\`
flowchart TD
  tests[tests: restarts] --> why{who handles it?}
  logs[logs: stays up] --> why
  why -->|because| sup[supervisor swallows it]
  sup --> fix[trap in the unit]
  fix --> ok([restarts])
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
show-me: Mermaid is the input to \`boardFlowchart\`, not the thing you hand
over. If drawing fails, say so rather than describing the drawing instead. An
explicit request for another output format overrides this. Drawing does not
authorize additional work.

\`boardPlace\` places a box below or right of an existing one: both shapes must
be a rectangle, ellipse or diamond, the anchor must exist, the new ID must be
unused, and placement happens once — it does not bind positions.
\`boardFlowchart\` takes at most 80 nodes, 120 edges and 32,768 source
characters, labels of 1–120 plain characters, node IDs and a namespace that
start with a letter and run to 24 characters, and leaves the board under 500
shapes. Choose an unused namespace and an origin clear of existing content.
Duplicate directed edges and existing ID collisions are refused. Split a larger
diagram across boards rather than truncating it. Both actions act on your own
session, so omit session, and use only actions actually present in your tool
catalogue. Neither helper is atomic and \`basedOnRevision\` is provenance, not a
lock: after an uncertain result, read before retrying so you do not duplicate
work.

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

/** Add a prepared launch file to the existing launch, named to pi by one flag, without replacing its model, shell, or default Tend guidance. */
function withLaunchFile(agent: AgentProgram, flag: "--skill" | "--extension", name: string, text: string): AgentProgram {
	return {
		...agent,
		files: { ...agent.files, [name]: text },
		command: (input) => {
			const path = input.files?.[name];
			if (!path) throw new Error(`Workers launch file ${name} was not prepared for this launch.`);
			const command = agent.command(input);
			return { ...command, args: [...command.args, flag, path] };
		},
	};
}

export const withSkill = (agent: AgentProgram, name: string, text: string): AgentProgram => withLaunchFile(agent, "--skill", name, text);

/** A pi extension of the Worker's own — tools beside Tend's, on the machine the Worker runs on. */
export const withExtension = (agent: AgentProgram, name: string, source: string): AgentProgram => withLaunchFile(agent, "--extension", name, source);

export const withBoardGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "board-drawing.md", boardGuidance);
