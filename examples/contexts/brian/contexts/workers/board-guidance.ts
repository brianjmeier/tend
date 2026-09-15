import type { AgentProgram } from "tend";

export const boardGuidance = `---
name: brian-worker-boards
description: Use before the first board patch of any diagram, flow, map, sketch, comparison or visual recap, even when Brian does not say "board". Also use when folding findings, reviews or status into an existing board.
---

# A board is a drawing, not a document

Everything Brian needs to *see* goes on the board; everything he needs to
*read* goes in chat. The test is countable, and you can run it on your own
patch before you send it — no picture needed.

## The five numbers (check them on your own JSON before you patch)

1. **A label is at most 5 words / 40 characters.** No sentences, no commas,
   no parentheses, no ticket numbers, no "(F3)" tags. If a box needs more, the
   box is right and the extra words belong in chat.
2. **A diagram is at most 12 boxes.** More than that is two diagrams: split by
   the question each one answers.
3. **Every box has at least one arrow.** A box with no arrow is a note. Delete
   it and say it in chat, or connect it. Rows of unconnected "tag" boxes are
   notes.
4. **Arrows carry the relation, in 1–3 words.** \`then\`, \`evaluates\`,
   \`seeds\`, \`blocks\`. Never write the relation inside a box.
5. **One patch per diagram.** Draw the whole node list and edge list in one
   \`board.patch\`; fix-ups are a second, small patch.

## Before you draw

Write the plan in chat first, as two lists — you will keep them:

\`\`\`
Q: how does ONE flag turn on in prototype-x only?
nodes: flag · condition slug=x · prototype-x · prototype-y · ON · OFF
edges: flag→condition · condition→prototype-x "match" · condition→prototype-y "no match" · prototype-x→ON · prototype-y→OFF
\`\`\`

The question is the diagram's title. A node that does not help answer the
question is not a node. Rectangles are things and steps, diamonds are
decisions and open questions, ellipses are starts and ends. Colour says one
thing: \`green\` shipped, \`amber\` open or delta, \`muted\` deferred. A legend
is never needed if colour is used this way.

Layout: flows left→right or top→bottom, boxes about 160×60, 80–120 px apart,
one row per stage. Grouping box (a large rect with no text) around a lane is
fine; its caption is a \`text\` shape at its top-left.

For any flow of six nodes or more, write the node and edge lists as a small
Mermaid \`flowchart TD|LR\` and hand it to the Workers boardFlowchart action
instead of placing boxes yourself. The lists are the plan you already owe
Brian, the layout is done for you, and the result is ordinary editable
shapes. The five numbers apply to Mermaid labels exactly as they apply to
box text.

## Folding findings into an existing diagram

A review finding changes a **colour**, adds **one box**, or changes an
**arrow label**. It never lengthens a label. "F1–F4 folded in" is a chat
sentence, not a box. A critic's card on the board is its linked box with a
two-word state (\`sound\`, \`2 blockers\`); the report itself stays in
mail/chat.

## After you draw (still no picture needed)

Call \`board.read\` for the geometry and check, from the JSON:

- longest label ≤ 40 chars;
- no box without an arrow;
- no two boxes whose rectangles overlap (compare x/y/w/h);
- no \`route: "hand"\` arrow you did not intend.

Only then fetch the image, once, to catch what geometry cannot show: an
arrow crossing a box, a caption sitting on a stroke. Fix with one small patch.

## Mechanics

The \`tend-board\` skill in your catalogue is the reference for ops, shape
fields, colours, links and file cards. Read the board before changing it,
preserve Brian's shapes, and update an existing diagram instead of adding a
duplicate one. Never deliver Mermaid, ASCII, SVG/HTML or generated diagram
images in chat as the visual, including when using other visual skills such
as show-me; if drawing fails, say so rather than describing the drawing
instead. Brian's explicit request for another output format overrides this.
Drawing does not authorize additional work.

The Workers \`boardPlace\` action places a box below or to the right of an
existing one: both shapes must be a rectangle, ellipse or diamond, the anchor
must exist, the new ID must be unused, and placement happens once — it does
not bind positions. \`boardFlowchart\` turns a \`flowchart TD\` or \`LR\` into
native shapes: one edge per line with declared labels, no edge chains,
subgraphs or styles; at most 80 nodes, 120 edges and 32,768 source
characters; labels of 1–120 plain characters; node IDs and the namespace
start with a letter and run to 24 characters; the resulting board stays under
500 shapes. Choose an unused namespace and an origin clear of existing
content. Duplicate directed edges and existing ID collisions are refused.
Split a larger diagram across boards rather than truncating it. Both actions
act on your own session, so omit session, and use only actions actually
present in your tool catalogue. Neither helper is atomic and
\`basedOnRevision\` is provenance, not a lock: after an uncertain result, read
before retrying so you do not duplicate work.

Brian may pair with you on your own workspace: a desk beside this conversation
shows your checkout's files and an editor over them. To point him at a file, call
the Workers filesReveal action with the path relative to your workspace root
(omit root: your own workspace is the default) and, when it helps, the start
and end line and column and a short note in your own words. A reveal
is a cue, never a jump: it opens nothing, writes nothing and moves nothing; Brian
presses Reveal when he wants to look. Point at one place at a time — a new cue
replaces the last. When Brian shares lines from the editor, his message carries a
"[tend file]" block: a header line naming the session, machine, root and path, a
line with the lines and the saved revision (or an unsaved draft over one), the
line "reference only — nothing has been written to this file", and the exact
text in a fence. Sharing lines is never an edit: what he wants done with them
is whatever he writes beside the block.
Treat that text as the truth of the file at that revision; read the file yourself
before editing it, because his editor may hold a newer draft.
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
	withSkill(agent, "brian-worker-boards.md", boardGuidance);
