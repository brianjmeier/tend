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

test("the Workers board guidance admits native Mermaid conversion only", () => {
	const prose = boardGuidance.replace(/\s+/g, " ");
	expect(prose).toContain("supported Mermaid flowcharts go through `boardMermaid` as native editable shapes");
	expect(prose).toContain("Draw other types with native shapes directly");
	expect(prose).toContain("Never deliver Mermaid, ASCII, SVG/HTML or generated diagram images in chat");
	const entry = prose.slice(prose.indexOf("**`boardMermaid`**"));
	const tool = entry.slice(0, entry.indexOf(" - **"));
	expect(tool).toContain("as `boardFlowchart` draws them");
	expect(tool).toContain("Unsupported types or constructs refuse");
	expect(tool).toContain("do not add an opaque Mermaid block through `board.patch`");
});
