import type { AgentProgram } from "tend";

export const boardGuidance = `---
name: brian-worker-boards
description: Use whenever Brian asks for something visual, a diagram, flow, sketch, map, or visual explanation in Workers. Draw on the board.
---

Whenever Brian asks for something visual, draw on your session board with native
editable shapes, even when he does not say "board". This includes architecture,
flows, dependencies, comparisons, timelines, and sketches. Make the drawing with
the available tools; describing it or printing a tool payload does not fulfill
the request. Create a board if none exists. Keep straightforward answers and the
explanation accompanying a drawing in chat.

Do not deliver Mermaid fences, ASCII diagrams, SVG/HTML visuals, or generated
diagram images in chat. Apply this destination preference when using other visual
skills, including show-me. Mermaid is allowed as input to boardFlowchart to create
editable board shapes, not as the visual delivered in chat. If board tools are
unavailable or drawing fails, explain the blocker without substituting a chat
visual or claiming success. Brian's explicit request for a different output format
overrides this preference. Follow his requested scope and degree of delegation;
drawing does not authorize additional work.

Read the board before changing it. Preserve existing notes and the human's
layout. Use the Workers boardPlace action for consistent spacing below or to
the right of an existing box. Placement happens once; it does not bind positions.
Both the anchor and the new shape must be a rectangle, ellipse, or diamond;
text, lines, arrows, and paths cannot be placement anchors. Width and height
must be positive, the gap nonnegative, and all bounds finite. The anchor must
already exist and the new shape ID must be unused.

Use boardFlowchart for a simple flowchart TD or LR with native editable shapes.
Write one edge per statement, with declared labels; do not use edge chains,
subgraphs, styles, or advanced Mermaid syntax. Choose an unused namespace and
an origin clear of existing content. These actions act on your own session;
omit session. Use only actions actually present in your tool catalogue.

Flowchart limits: at most 80 nodes, 120 edges, and 32,768 source characters.
Labels must contain 1–120 plain characters, with no markup, control characters,
or syntax delimiters. Node IDs and the namespace must start with a letter,
followed by up to 23 letters, digits, or underscores. The resulting board,
including existing content and every new node and arrow, must not exceed 500
shapes. Duplicate directed edges and existing shape ID collisions are refused.
The origin coordinates must be finite. Split larger diagrams across boards
instead of truncating content or overwriting existing shapes.

After a change, read the resulting board and inspect its image for clipped labels,
overlaps, and unclear arrows. Adjust using ordinary board patches. Keep diagrams
current as the design changes; update existing shapes instead of adding duplicate
diagrams. Explain what changed after feedback. Neither helper guarantees perfect
layout or atomic read-and-write: basedOnRevision is provenance, not a revision
lock. After an uncertain result, read before retrying so you do not duplicate work.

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
