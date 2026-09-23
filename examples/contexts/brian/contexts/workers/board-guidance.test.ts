import { expect, test } from "bun:test";
import { TEND_BOARD_SKILL } from "../../../../../packages/tend/src/agent-guidance";
import { mermaidFlowchart } from "tend/kit";
import { boardGuidance } from "./board-guidance";

const flowcharts = (skill: string): string[] =>
	[...skill.matchAll(/```\n(flowchart (?:TD|LR)\n[\s\S]*?)```/g)].map((match) => match[1]!);

test("every flowchart a skill shows an agent is one the helper accepts", () => {
	const skills = { "tend-board": TEND_BOARD_SKILL, "board-drawing": boardGuidance };
	for (const [name, skill] of Object.entries(skills)) {
		const sources = flowcharts(skill);
		expect(sources.length).toBeGreaterThan(0);
		for (const source of sources) {
			const plan = mermaidFlowchart(source, {
				destination: { session: "session-1", board: "sheet" },
				board: { revision: 0, shapes: [] },
				namespace: name.replace(/-/g, ""),
				origin: { x: 0, y: 0 },
			});
			expect(plan.patch.ops.length).toBeGreaterThan(0);
		}
	}
});

test("the Workers board guidance takes the Mermaid agents write: no ban on edge chains (BD-30)", () => {
	const prose = boardGuidance.replace(/\s+/g, " ");
	expect(prose).not.toContain("edge chains");
	expect(prose).not.toContain("one directed edge per statement");
	expect(prose).toContain("chains and `&`");
});

/* BD-53: the Workers copy says what Tend's does — any Mermaid goes on the
   board with boardMermaid, flowcharts natively — and never that Mermaid is
   only boardFlowchart's input. */
test("the Workers board guidance puts any Mermaid on the board with boardMermaid", () => {
	const prose = boardGuidance.replace(/\s+/g, " ");
	expect(prose).not.toContain("Mermaid is input to `boardFlowchart`");
	expect(prose).not.toMatch(/Mermaid (source )?(is|may be) (only )?(an )?input/i);
	expect(prose).toContain("any Mermaid goes on the board with `boardMermaid`");
	expect(prose).toContain("flowcharts become native editable shapes, and every other type one diagram shape that keeps its source");
	expect(prose).toContain("Never deliver Mermaid, ASCII, SVG/HTML or generated diagram images in chat");
	const entry = prose.slice(prose.indexOf("**`boardMermaid`**"));
	const tool = entry.slice(0, entry.indexOf(" - **"));
	expect(tool).toContain("as `boardFlowchart` draws it");
	expect(tool).toContain("read a diagram as its source with `board.read`");
	expect(tool).toContain("`board.patch` `set {id, fields: {source}}`");
	expect(tool).toContain("The board image shows a diagram only as a labelled box");
});
