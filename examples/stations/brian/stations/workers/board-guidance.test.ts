import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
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
	expect(prose).toContain("supported Mermaid flowcharts, ER diagrams, class diagrams, state diagrams and mindmaps go through `boardMermaid` as native editable shapes");
	expect(prose).toContain("Draw other types with native shapes directly");
	expect(prose).toContain("Never deliver Mermaid, ASCII, SVG/HTML or generated diagram images in chat");
	const entry = prose.slice(prose.indexOf("**`boardMermaid`**"));
	const tool = entry.slice(0, entry.indexOf(" - **"));
	expect(tool).toContain("as `boardFlowchart` draws them");
	expect(tool).toContain("ER entities are boxes and cardinality relationships are bound lines");
	expect(tool).toContain("class relation ends and dashes stay native");
	expect(tool).toContain("state transitions become bound arrows");
	expect(tool).toContain("mindmap nodes become boxes or bare text, with bound lines from each parent to its children");
	expect(tool).toContain("Unsupported types or constructs refuse");
	expect(tool).toContain("do not add an opaque Mermaid block through `board.patch`");
});

test("flowchart guidance matches the native reader's accepted subset and refusals", () => {
	const prose = boardGuidance.replace(/\s+/g, " ");
	const authoring = readFileSync(new URL("../../../../../docs/board-authoring.md", import.meta.url), "utf8").replace(/\s+/g, " ");
	expect(prose).toContain("Ordinary `%%` comments are listed in the answer's `unsaid`");
	expect(prose).toContain("Dotted and thick links, Mermaid directives, styling, click and accessibility lines, and subgraphs refuse before a write");
	expect(authoring).toContain("Styling and alternate strokes refuse before a write");
	expect(authoring).toContain("A class such as `A:::name` refuses");
	const input = {
		destination: { session: "session-1", board: "sheet" },
		board: { revision: 0, shapes: [] },
		namespace: "guide",
		origin: { x: 0, y: 0 },
	} satisfies Parameters<typeof mermaidFlowchart>[1];
	const accepted = mermaidFlowchart("flowchart TD\n %% note\n A[a] --> B[b]", input);
	expect(accepted.unsaid).toEqual(["not drawn: the comment %% note"]);
	expect(accepted.patch.ops.map((op) => op.op === "add" ? op.shape.kind : op.op)).toEqual(["rect", "rect", "arrow"]);
	for (const [source, reason] of [
		["flowchart TD\n A[a] -.-> B[b]", "dotted"],
		["flowchart TD\n A[a] ==> B[b]", "thick"],
		["flowchart TD\n A[a]:::hot", "class"],
		["flowchart TD\n A[a]\n style A fill:red", "style"],
		["%%{init: {theme: 'dark'}}%%\nflowchart TD\n A[a]", "directive"],
	] as const) expect(() => mermaidFlowchart(source, input)).toThrow(reason);
});
