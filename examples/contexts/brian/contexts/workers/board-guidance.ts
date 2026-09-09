import type { AgentProgram } from "tend";

export const boardGuidance = `---
name: brian-worker-boards
description: Brian's preferences for explaining and updating engineering diagrams in Workers.
---

Use a board when a diagram helps explain architecture, a flow, dependencies, or
alternatives. Keep straightforward answers in chat. Follow Brian's requested
scope and degree of delegation; drawing does not authorize additional work.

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
`;

/** Add a prepared skill to the existing launch without replacing its model, shell, or default Tend guidance. */
export function withBoardGuidance(agent: AgentProgram): AgentProgram {
	const name = "brian-worker-boards.md";
	const guided: AgentProgram = {
		...agent,
		files: { ...agent.files, [name]: boardGuidance },
		command: (input) => {
			const path = input.files?.[name];
			if (!path) throw new Error("Workers board guidance was not prepared for this launch.");
			const command = agent.command(input);
			return { ...command, args: [...command.args, "--skill", path] };
		},
	};
	return guided;
}
