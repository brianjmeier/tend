import { expect, test } from "bun:test";
import type { BoardOp, BoardPatchInput } from "../../../tend/src/handle";
import type { ActionProps, Tend } from "../../../tend/src/index";
import { validateActionInput } from "../../../tend/src/action-schema";

import { boardDrawingBounds } from "../../../boards/src/board-fit";
import { boardToSvg } from "../../../boards/src/board-svg";

const noPages = (page: { readonly id: string }): never => { throw new Error(`The board drew page ${page.id} without its face.`) };
import { BOARD_MAX_MERMAID_CHARS } from "../../../boards/src/board-geometry";
import { boardActions } from "./board-actions";
import { mermaidEr } from "./mermaid-er";
import { mermaidState } from "./mermaid-state";

type Shape = Extract<BoardOp, { op: "add" }>["shape"];

const plan = { id: "plan", kind: "rect", x: 100, y: 100, w: 200, h: 80, text: "Plan" } as const;
const note = { id: "note", kind: "text", x: -400, y: 0, text: "By hand" } as const;

const fixture = (shapes: readonly Shape[] = [plan, note]) => {
	const patches: BoardPatchInput[] = [];
	const tend = {
		board: {
			read: async () => ({ owner: { session: "session-1" }, boards: { sheet: { revision: 7, shapes: [...shapes] } } }),
			patch: async (patch: BoardPatchInput) => { patches.push(patch); return { revision: 8 }; },
		},
	} as unknown as Pick<Tend, "board">;
	const ctx = {
		id: "workers", title: "Workers",
		sessions: [{ id: "session-1" }],
		caller: { kind: "agent", sessionId: "session-1" },
	} as unknown as ActionProps;
	const flowchart = (input: object) => boardActions.boardFlowchart.run(tend, input as never, ctx);
	return { tend, ctx, patches, flowchart };
};

const boxes = (patch: BoardPatchInput) =>
	patch.ops.flatMap((op) => (op.op === "add" && op.shape.kind !== "arrow" && "w" in op.shape ? [op.shape] : []));

test("an absolute origin still inserts where the caller asked", async () => {
	const { patches, flowchart } = fixture();
	const answer = await flowchart({ board: "sheet", source: "flowchart TD\nA[One] --> B[Two]", namespace: "ns", x: 400, y: 50 });
	expect(answer.origin).toEqual({ x: 400, y: 50 });
	expect(answer.basedOnRevision).toBe(7);
	expect(Math.min(...boxes(patches[0]!).map((box) => box.y))).toBe(50);
	expect(Math.min(...boxes(patches[0]!).map((box) => box.x))).toBe(400);
});

test("an anchored diagram lands under the anchor by its own extent, aligned as asked", async () => {
	const { patches, flowchart } = fixture();
	const answer = await flowchart({ board: "sheet", source: "flowchart TD\nA[One] --> B[Two]", namespace: "ns", anchor: "plan", relation: "below", gap: 40 });
	expect(answer.origin).toEqual({ x: plan.x, y: plan.y + plan.h + 40 });
	expect(answer.side).toBe("below");
	expect(Math.min(...boxes(patches[0]!).map((box) => box.y))).toBe(plan.y + plan.h + 40);

	const beside = fixture();
	const right = await beside.flowchart({ board: "sheet", source: "flowchart LR\nA[One] --> B[Two]", namespace: "ns", anchor: "plan", relation: "rightOf", gap: 30, alignment: "center" });
	expect(right.origin.x).toBe(plan.x + plan.w + 30);
	const drawn = boxes(beside.patches[0]!);
	const height = Math.max(...drawn.map((box) => box.y + box.h)) - Math.min(...drawn.map((box) => box.y));
	expect(right.origin.y).toBe(plan.y + (plan.h - height) / 2);
});

test("exactly one origin: both or neither refuses, and the board is never patched", async () => {
	const { patches, flowchart } = fixture();
	const source = "flowchart TD\nA[One]";
	for (const input of [
		{ board: "sheet", source, namespace: "ns" },
		{ board: "sheet", source, namespace: "ns", x: 0, y: 0, anchor: "plan", relation: "below", gap: 10 },
		{ board: "sheet", source, namespace: "ns", x: 0 },
		{ board: "sheet", source, namespace: "ns", anchor: "plan", relation: "below" },
	]) {
		await expect(flowchart(input)).rejects.toThrow();
	}
	await expect(flowchart({ board: "sheet", source, namespace: "ns", x: 0, y: 0, alignment: "center" })).rejects.toThrow("complete origin");
	await expect(flowchart({ board: "sheet", source, namespace: "ns", anchor: "missing", relation: "below", gap: 10 })).rejects.toThrow("anchor");
	await expect(flowchart({ board: "sheet", source, namespace: "ns", anchor: "note", relation: "below", gap: 10 })).rejects.toThrow("rect, ellipse or diamond");
	expect(patches).toHaveLength(0);
});

test("several diagrams in one anchored call are one patch, stacked from the resolved origin", async () => {
	const { patches, flowchart } = fixture();
	const source = "flowchart TD\nA[One] --> B[Two]\nflowchart TD\nA[Three]";
	const answer = await flowchart({ board: "sheet", source, namespace: "ns", anchor: "plan", relation: "below", gap: 20 });
	expect(patches).toHaveLength(1);
	expect(answer.origin).toEqual({ x: plan.x, y: plan.y + plan.h + 20 });
	const drawn = boxes(patches[0]!);
	expect(drawn.map((box) => box.id)).toEqual(["ns:0:node:A", "ns:0:node:B", "ns:1:node:A"]);
	expect(Math.min(...drawn.map((box) => box.y))).toBe(plan.y + plan.h + 20);
});

test("a self-cycle anchored below a box keeps its bends clear of the anchor", async () => {
	const { patches, flowchart } = fixture();
	const answer = await flowchart({ board: "sheet", source: "flowchart TD\nA[Loop] --> A", namespace: "ns", anchor: "plan", relation: "below", gap: 10 });
	const bends = patches[0]!.ops.flatMap((op) => (op.op === "add" && op.shape.kind === "arrow" ? op.shape.points ?? [] : []));
	expect(bends.length).toBeGreaterThan(1);
	for (const bend of bends) {
		expect(bend.y).toBeGreaterThanOrEqual(plan.y + plan.h + 10);
		expect(bend.x).toBeGreaterThanOrEqual(plan.x);
	}
	expect(answer.origin.y).toBeGreaterThan(plan.y + plan.h + 10);
});

test("boardPlace aligns at the start when no alignment is given, as boardFlowchart does", async () => {
	const { tend, ctx, patches } = fixture();
	const place = (input: object) => boardActions.boardPlace.run(tend, input as never, ctx);
	await place({ board: "sheet", id: "under", kind: "rect", text: "Under", anchor: "plan", relation: "below", gap: 20, w: 120, h: 60 });
	await place({ board: "sheet", id: "beside", kind: "rect", text: "Beside", anchor: "plan", relation: "rightOf", gap: 20, w: 120, h: 60 });
	await place({ board: "sheet", id: "centred", kind: "rect", text: "Centred", anchor: "plan", relation: "below", gap: 20, alignment: "center", w: 120, h: 60 });
	expect(patches.map((patch) => patch.ops[0])).toEqual([
		{ op: "add", shape: { id: "under", kind: "rect", text: "Under", x: plan.x, y: plan.y + plan.h + 20, w: 120, h: 60 } },
		{ op: "add", shape: { id: "beside", kind: "rect", text: "Beside", x: plan.x + plan.w + 20, y: plan.y, w: 120, h: 60 } },
		{ op: "add", shape: { id: "centred", kind: "rect", text: "Centred", x: plan.x + (plan.w - 120) / 2, y: plan.y + plan.h + 20, w: 120, h: 60 } },
	]);
});

test("boardPlace with keep: true stores the relation it placed with; without it, nothing is stored", async () => {
	const { tend, ctx, patches } = fixture();
	const place = (input: object) => boardActions.boardPlace.run(tend, input as never, ctx);
	await place({ board: "sheet", id: "kept", kind: "rect", text: "Kept", anchor: "plan", relation: "below", gap: 30, w: 120, h: 60, keep: true });
	await place({ board: "sheet", id: "beside", kind: "rect", text: "Beside", anchor: "plan", relation: "rightOf", gap: 20, w: 120, h: 60, keep: true });
	await place({ board: "sheet", id: "once", kind: "rect", text: "Once", anchor: "plan", relation: "below", gap: 30, w: 120, h: 60 });
	const added = patches.map((patch) => patch.ops[0]);
	expect(added[0]).toMatchObject({ op: "add", shape: { id: "kept", place: { below: "plan", gap: 30 } } });
	expect(added[1]).toMatchObject({ op: "add", shape: { id: "beside", place: { right: "plan", gap: 20 } } });
	expect(added[2]).toMatchObject({ op: "add", shape: { id: "once" } });
	expect(added[2]).not.toHaveProperty("shape.place");
});

test("boardPlace keeps clear of a note beside the anchor and says which side it used (BD-31)", async () => {
	const { tend, ctx, patches } = fixture([plan, { id: "aside", kind: "text", x: 310, y: 120, text: "an aside the user wrote" }]);
	const answer = await boardActions.boardPlace.run(tend, { board: "sheet", id: "next", kind: "rect", text: "Next", anchor: "plan", relation: "rightOf", gap: 20, w: 120, h: 60 } as never, ctx);
	expect(answer.side).toBe("rightOf");
	const placed = patches[0]!.ops[0]!;
	if (placed.op !== "add" || placed.shape.kind !== "rect") throw new Error("expected a box");
	const aside = boardDrawingBounds([{ id: "aside", kind: "text", x: 310, y: 120, text: "an aside the user wrote" }])!;
	expect(placed.shape).toMatchObject({ x: plan.x + plan.w + 20, y: aside.y + aside.h + 20 });
});

test("an agent may not draw on another session's board", async () => {
	const { flowchart } = fixture();
	await expect(flowchart({ board: "sheet", session: "session-2", source: "flowchart TD\nA[One]", namespace: "ns", x: 0, y: 0 }))
		.rejects.toThrow("your own session");
});

const drawing: readonly Shape[] = [
	plan,
	{ id: "ns:0:node:A", kind: "rect", x: 100, y: 300, w: 160, h: 90, text: "One", color: "amber" },
	{ id: "ns:0:node:B", kind: "rect", x: 100, y: 460, w: 160, h: 90, text: "Two" },
	{ id: "ns:0:edge:0", kind: "arrow", from: "ns:0:node:A", to: "ns:0:node:B", route: "auto" },
];

test("a drawing reads back as source with what the source cannot say, and a same-saying revision patches nothing", async () => {
	const { tend, ctx, patches } = fixture(drawing);
	const read = await boardActions.boardFlowchartSource.run(tend, { board: "sheet", namespace: "ns" }, ctx);
	expect(read).toEqual({ basedOnRevision: 7, source: "flowchart TD\n  A[One]\n  B[Two]\n  A --> B", unsaid: ["A is amber"] });
	const same = await boardActions.boardFlowchartRevise.run(tend, { board: "sheet", namespace: "ns", source: read.source }, ctx);
	expect(same).toEqual({ basedOnRevision: 7, summary: { added: 0, removed: 0, changed: 0, kept: 3 }, unchanged: true });
	expect(patches).toEqual([]);
});

test("a revision patches only the difference and keeps the colour of the node it relabels", async () => {
	const { tend, ctx, patches } = fixture(drawing);
	const answer = await boardActions.boardFlowchartRevise.run(tend, {
		board: "sheet", namespace: "ns", source: "flowchart TD\n  A[Uno] --> B[Two]\n  B --> C[Three]",
	}, ctx);
	expect(answer).toMatchObject({ basedOnRevision: 7, summary: { added: 2, removed: 0, changed: 1, kept: 2 } });
	expect(patches[0]!.ops.map((op) => op.op)).toEqual(["replace", "add", "add"]);
	expect(patches[0]!.ops[0]).toMatchObject({ op: "replace", shape: { id: "ns:0:node:A", text: "Uno", color: "amber", x: 100, y: 300 } });
});

test("an occupied absolute origin returns the actual collision-free placement", async () => {
  const { patches, flowchart } = fixture();
  const answer = await flowchart({ board: "sheet", source: "flowchart TD\nA[New]", namespace: "ns", x: plan.x, y: plan.y });
  const node = boxes(patches[0]!)[0]!;
  expect(node.y).toBeGreaterThanOrEqual(plan.y + plan.h);
  expect(answer.origin).toEqual({ x: node.x, y: node.y });
});

const chainShapes = (count: number): Shape[] => {
	const nodes = Array.from({ length: count }, (_, index): Shape => ({
		id: `ns:0:node:A${index}`, kind: "rect", x: 100, y: 300 + index * 160, w: 160, h: 90, text: `Node ${index}`,
	}));
	const edges = Array.from({ length: count - 1 }, (_, index): Shape => ({
		id: `ns:0:edge:${index}`, kind: "arrow", from: `ns:0:node:A${index}`, to: `ns:0:node:A${index + 1}`, route: "auto",
	}));
	return [...nodes, ...edges];
};

test("a revision past the patch budget refuses and calls no board.patch", async () => {
	const { tend, ctx, patches } = fixture(chainShapes(51));
	const source = [
		"flowchart TD",
		...Array.from({ length: 51 }, (_, index) => `  B${index}[Node ${index}]`),
		...Array.from({ length: 50 }, (_, index) => `  B${index} --> B${index + 1}`),
	].join("\n");
	await expect(boardActions.boardFlowchartRevise.run(tend, { board: "sheet", namespace: "ns", source }, ctx))
		.rejects.toThrow("202 operations exceed the 200-operation revision budget");
	expect(patches).toHaveLength(0);
});

const budgetSource = (nodeCount: number, edgeCount: number): string => {
	const nodes = Array.from({ length: nodeCount }, (_, index) => `N${index}[Node]`);
	const edges: string[] = [];
	for (let to = 1; to < nodeCount && edges.length < edgeCount; to++) {
		for (let from = 0; from < to && edges.length < edgeCount; from++) {
			edges.push(`N${from} --> N${to}`);
		}
	}
	return ["flowchart TD", ...nodes, ...edges].join("\n");
};

test("an insertion past the source budget refuses before any board.patch", async () => {
	const { patches, flowchart } = fixture();
	await expect(flowchart({ board: "sheet", source: budgetSource(80, 121), namespace: "ns", x: 0, y: 0 }))
		.rejects.toThrow("120 edges");
	expect(patches).toHaveLength(0);
});

test("an insertion at exactly 200 additions patches once with no splitting", async () => {
	const { patches, flowchart } = fixture();
	const answer = await flowchart({ board: "sheet", source: budgetSource(80, 120), namespace: "ns", x: 0, y: 0 });
	expect(answer.basedOnRevision).toBe(7);
	expect(patches).toHaveLength(1);
	expect(patches[0]!.ops).toHaveLength(200);
	expect(patches[0]!.ops.filter((op) => op.op === "add")).toHaveLength(200);
});

const sequence = "sequenceDiagram\r\n\tAgent->>Daemon: board.patch  \r\n\tDaemon-->>Agent: revision\r\n";

const mermaidFixture = (shapes: readonly Shape[] = [plan, note]) => {
	const made = fixture(shapes);
	return { ...made, mermaid: (input: object) => boardActions.boardMermaid.run(made.tend, input as never, made.ctx) };
};

test("a flowchart goes native: the very shapes boardFlowchart draws, in one patch", async () => {
	const source = "flowchart LR\n  A[Read the board] --> B{Clear?}\n  B -->|yes| C[Draw]\n  B -->|no| D[Move past]";
	for (const at of [{ x: 400, y: 50 }, { anchor: "plan", relation: "below", gap: 40, alignment: "center" }]) {
		const viaFlowchart = fixture();
		const expected = await viaFlowchart.flowchart({ board: "sheet", source, namespace: "ns", ...at });
		const { patches, mermaid } = mermaidFixture();
		const answer = await mermaid({ board: "sheet", source, namespace: "ns", ...at });
		expect(patches).toEqual(viaFlowchart.patches);
		expect(answer).toEqual({ kept: "native", ...expected });
		expect(answer.ids).toEqual(patches[0]!.ops.flatMap((op) => op.op === "add" ? [op.shape.id] : []));
		expect(patches[0]!.ops.some((op) => op.op === "add" && op.shape.kind === "mermaid")).toBe(false);
		const image = boardToSvg({ revision: 8, shapes: patches[0]!.ops.flatMap((op) => op.op === "add" ? [op.shape] : []) }, noPages);
		expect(image.svg).toContain("Read the board");
		expect(image.svg).toContain("Clear?");
		expect(image.svg).not.toContain("read its source with board.read");
	}
});

test("boardConvertLegacy explicitly converts one supported legacy block in one revision guarded patch", async () => {
	const legacy = { id: "old", kind: "mermaid", x: 320, y: 180, w: 400, h: 260, source: "flowchart LR\nA[Read] --> B[Write]" } as const;
	const { tend, ctx, patches } = fixture([plan, legacy]);
	const answer = await boardActions.boardConvertLegacy.run(tend, { board: "sheet", id: "old", expectedRevision: 7 }, ctx);
	expect(answer).toMatchObject({ status: "converted", type: "flowchart", origin: { x: 320, y: 180 } });
	expect(patches).toHaveLength(1);
	expect(patches[0]).toMatchObject({ board: "sheet", expectedRevision: 7 });
	expect(patches[0]!.ops[0]).toEqual({ op: "remove", id: "old" });
	expect(patches[0]!.ops.filter(op => op.op === "add")).toHaveLength(3);
});

test("boardConvertLegacy refuses unsaid source loss and stale preflight without writing", async () => {
	const legacy = { id: "old", kind: "mermaid", x: 0, y: 0, w: 300, h: 200, source: "flowchart LR\n%% a human note\nA[Read] --> B[Write]" } as const;
	const { tend, ctx, patches } = fixture([legacy]);
	await expect(boardActions.boardConvertLegacy.run(tend, { board: "sheet", id: "old", expectedRevision: 7 }, ctx)).rejects.toThrow("Accept this loss explicitly");
	expect(patches).toHaveLength(0);
	const stale = await boardActions.boardConvertLegacy.run(tend, { board: "sheet", id: "old", expectedRevision: 6 }, ctx);
	expect(stale).toMatchObject({ status: "stale", currentRevision: 7 });
	expect(patches).toHaveLength(0);
});

test("boardConvertLegacy reports a concurrent writer refusal as stale and keeps the source", async () => {
	const legacy = { id: "old", kind: "mermaid", x: 0, y: 0, w: 300, h: 200, source: "flowchart LR\nA[Read] --> B[Write]" } as const;
	const { tend, ctx } = fixture([legacy]);
	let reads = 0;
	tend.board.patch = async () => { throw new Error('The board "sheet" is at revision 8, not expected revision 7.'); };
	tend.board.read = async () => ({ owner: { session: "session-1" }, boards: { sheet: { revision: ++reads === 1 ? 7 : 8, shapes: [legacy] } } });
	const answer = await boardActions.boardConvertLegacy.run(tend, { board: "sheet", id: "old", expectedRevision: 7 }, ctx);
	expect(answer).toMatchObject({ status: "stale", currentRevision: 8, reason: "The board changed during conversion; the original block was left untouched. Read it again before retrying." });
});

test("boardConvertLegacy does not treat an unrelated expected-revision error as a stale board", async () => {
	const legacy = { id: "old", kind: "mermaid", x: 0, y: 0, w: 300, h: 200, source: "flowchart LR\nA[Read] --> B[Write]" } as const;
	const { tend, ctx } = fixture([legacy]);
	const read = tend.board.read;
	let reads = 0;
	tend.board.read = async input => { reads += 1; return read(input); };
	tend.board.patch = async () => { throw new Error("storage could not encode expected revision metadata"); };
	await expect(boardActions.boardConvertLegacy.run(tend, { board: "sheet", id: "old", expectedRevision: 7 }, ctx))
		.rejects.toThrow("storage could not encode expected revision metadata");
	expect(reads).toBe(1);
});

test("boardConvertLegacy reports a failed conflict reread as unavailable, not stale", async () => {
	const legacy = { id: "old", kind: "mermaid", x: 0, y: 0, w: 300, h: 200, source: "flowchart LR\nA[Read] --> B[Write]" } as const;
	const { tend, ctx } = fixture([legacy]);
	const read = tend.board.read;
	let reads = 0;
	tend.board.read = async input => {
		reads += 1;
		if (reads > 1) throw new Error("socket closed");
		return read(input);
	};
	tend.board.patch = async () => { throw new Error('The board "sheet" is at revision 8, not expected revision 7.'); };
	await expect(boardActions.boardConvertLegacy.run(tend, { board: "sheet", id: "old", expectedRevision: 7 }, ctx))
		.rejects.toThrow("current state could not be read");
});

test("an unsupported Mermaid type refuses before any patch", async () => {
	const { patches, mermaid } = mermaidFixture();
	await expect(mermaid({ board: "sheet", source: sequence, namespace: "flow", x: 400, y: 50 })).rejects.toThrow("No native sequenceDiagram converter yet. Supported today: flowchart, graph, erDiagram, classDiagram, stateDiagram-v2, stateDiagram and mindmap.");
	expect(patches).toHaveLength(0);
});

test("boardMermaid inserts ER entities and cardinality lines in one native patch", async () => {
	const source = "erDiagram\nA ||--o{ B : owns\nB }o..|| C : uses";
	const { patches, mermaid } = mermaidFixture();
	const answer = await mermaid({ board: "sheet", source, namespace: "er", x: 400, y: 50 });
	expect(answer).toMatchObject({ kept: "native", basedOnRevision: 7 });
	expect(patches).toHaveLength(1);
	expect(patches[0]!.ops.map(op => op.op)).toEqual(["add", "add", "add", "add", "add"]);
	expect(patches[0]!.ops.flatMap(op => op.op === "add" && op.shape.kind === "line" ? [op.shape] : [])).toEqual([
		expect.objectContaining({ kind: "line", text: "1 owns 0..*", labelBeside: true }),
		expect.objectContaining({ kind: "line", text: "0..* uses 1", dash: true, labelBeside: true }),
	]);
	expect(patches[0]!.ops.some(op => op.op === "add" && op.shape.kind === "mermaid")).toBe(false);
});

test("boardMermaid inserts stateDiagram-v2 and older stateDiagram as native state shapes", async () => {
	for (const header of ["stateDiagram-v2", "stateDiagram"]) {
		const source = `${header}\n[*] --> Still\nStill --> Moving : go\nMoving --> [*]`;
		const { patches, mermaid } = mermaidFixture();
		const answer = await mermaid({ board: "sheet", source, namespace: "states", x: 400, y: 50 });
		expect(answer).toMatchObject({ kept: "native", basedOnRevision: 7 });
		expect(patches).toHaveLength(1);
		expect(patches[0]!.ops.map(op => op.op)).toEqual(Array(7).fill("add"));
		expect(patches[0]!.ops.flatMap(op => op.op === "add" ? [op.shape.kind] : [])).toEqual([
			"ellipse", "rect", "rect", "ellipse", "arrow", "arrow", "arrow",
		]);
		expect(patches[0]!.ops.some(op => op.op === "add" && op.shape.kind === "mermaid")).toBe(false);
	}
});

test("stateDiagram notes and mixed diagram types refuse before any authored patch", async () => {
	for (const source of [
		"stateDiagram-v2\nA --> B\nnote right of A : private",
		"stateDiagram-v2\nA --> B\nerDiagram\nA ||--|| B : pairs",
		"stateDiagram-v2\nA\nmindmap",
		"classDiagram\nclass A\nstateDiagram-v2\nA --> B",
	]) {
		const { patches, mermaid } = mermaidFixture();
		await expect(mermaid({ board: "sheet", source, namespace: "states", x: 0, y: 0 })).rejects.toThrow();
		expect(patches).toEqual([]);
	}
});

test("boardMermaidSource and Revise route a state namespace by native ID", async () => {
	const source = "stateDiagram\nA --> B : first\nA --> B : second";
	const plan = mermaidState(source, { destination: { station: "design", board: "sheet" }, board: { revision: 0, shapes: [] }, namespace: "states", origin: { x: 100, y: 100 } });
	const shapes = plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : []);
	const { tend, ctx, patches } = fixture(shapes);
	const input = { board: "sheet", namespace: "states" };
	const read = await boardActions.boardMermaidSource.run(tend, input, ctx);
		expect(read).toMatchObject({ type: "stateDiagram-v2", basedOnRevision: 7 });
		expect(read.source).toContain("A --> B : first\n  A --> B : second");
		expect(await boardActions.boardFlowchartSource.run(tend, input, ctx)).toMatchObject({ source: read.source });
		expect(await boardActions.boardMermaidRevise.run(tend, { ...input, source: read.source }, ctx))
			.toMatchObject({ type: "stateDiagram-v2", unchanged: true });
		expect(patches).toEqual([]);
		const revised = await boardActions.boardMermaidRevise.run(tend, { ...input, source: read.source.replace("first", "renamed") }, ctx);
		expect(revised).toMatchObject({ type: "stateDiagram-v2", summary: { changed: 1 } });
		expect(patches[0]!.ops).toMatchObject([{ op: "replace", shape: { text: "renamed" } }]);
});

test("unsupported ER syntax refuses before any native patch", async () => {
  for (const source of ["erDiagram\nA ||--o{ B : owns\nsubgraph S", "erDiagram\nA ||--o{ B : owns\nclassDef red fill:#f00", "erDiagram\nA\nmindmap"]) {
		const { patches, mermaid } = mermaidFixture();
		await expect(mermaid({ board: "sheet", source, namespace: "er", x: 0, y: 0 })).rejects.toThrow();
		expect(patches).toEqual([]);
	}
});

test("mixed diagrams refuse atomically, while an erDiagram-shaped flowchart node remains legal", async () => {
	for (const source of [
		"flowchart TD\nA --> B\nerDiagram\nA ||--o{ B : owns",
		"erDiagram\nA ||--o{ B : owns\nflowchart TD\nA --> B",
		"flowchart TD\nA --> B\nsequenceDiagram",
		"erDiagram\nA ||--o{ B : owns\nerDiagram\nB ||--|| C : has",
	]) {
		const { patches, mermaid } = mermaidFixture();
		await expect(mermaid({ board: "sheet", source, namespace: "mixed", x: 0, y: 0 })).rejects.toThrow();
		expect(patches).toEqual([]);
	}
	const { patches, mermaid } = mermaidFixture();
	await mermaid({ board: "sheet", source: "flowchart TD\nerDiagram[Entity] --> B", namespace: "legal", x: 0, y: 0 });
	expect(patches).toHaveLength(1);
});

test("generic Mermaid source and revision route by native ID, with flowchart names kept as aliases", async () => {
	const source = "erDiagram\nA ||--o{ B : owns\nA {\nstring id PK\n}";
	const native = mermaidEr(source, { destination: { station: "design", board: "sheet" }, board: { revision: 0, shapes: [] }, namespace: "er", origin: { x: 100, y: 100 } });
	const shapes = native.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : []);
	const { tend, ctx, patches } = fixture(shapes);
	const input = { board: "sheet", namespace: "er" };
	const read = await boardActions.boardMermaidSource.run(tend, input, ctx);
	expect(read.type).toBe("erDiagram");
	expect(read.basedOnRevision).toBe(7);
	expect(read.source).toContain("A ||--o{ B : owns");
	expect(await boardActions.boardFlowchartSource.run(tend, input, ctx)).toMatchObject({ source: read.source });
	const same = await boardActions.boardMermaidRevise.run(tend, { ...input, source: read.source }, ctx);
	expect(same).toMatchObject({ type: "erDiagram", unchanged: true });
	expect(await boardActions.boardFlowchartRevise.run(tend, { ...input, source: read.source }, ctx)).toMatchObject({ unchanged: true });
	expect(patches).toEqual([]);
	const revised = await boardActions.boardMermaidRevise.run(tend, { ...input, source: read.source.replace("string id PK", "string key PK") }, ctx);
	expect(revised).toMatchObject({ type: "erDiagram", summary: { changed: 1 } });
	expect(patches[0]!.ops).toMatchObject([{ op: "replace", shape: { id: "er:0:er:node:A", text: "A\nstring key PK" } }]);
});

test("the authored action schema refuses the former as: diagram escape hatch", () => {
	expect(() => validateActionInput(boardActions.boardMermaid.input, {
		board: "sheet", source: "flowchart TD\n A --> B", namespace: "flow", x: 0, y: 0, as: "diagram",
	})).toThrow('unknown key "as"');
});

test("a native diagram lands beside an anchor and stays clear of existing content", async () => {
	const { patches, mermaid } = mermaidFixture();
	const answer = await mermaid({ board: "sheet", source: "flowchart LR\n A[Start] --> B[Done]", namespace: "flow", anchor: "plan", relation: "rightOf", gap: 30, alignment: "center" });
	expect(answer).toMatchObject({ kept: "native", side: "rightOf" });
	expect(patches).toHaveLength(1);
	expect(patches[0]!.ops).toHaveLength(3);
});

test("unsupported flowchart constructs refuse by reason and leave the board unchanged", async () => {
	for (const source of [
		"flowchart TD\n  subgraph Client\n    A --> B\n  end",
		"flowchart XY\n A --> B",
	]) {
		const { patches, mermaid } = mermaidFixture();
		await expect(mermaid({ board: "sheet", source, namespace: "kept", x: 0, y: 200 })).rejects.toThrow("Supported today: flowchart, graph, erDiagram, classDiagram, stateDiagram-v2, stateDiagram and mindmap.");
		expect(patches).toHaveLength(0);
	}
});

test("semantic Mermaid syntax refuses before every authored flowchart write", async () => {
	const cases = [
		["flowchart TD\n A[A]:::red", "class"],
		["flowchart TD\n A[A]\n style A fill:#f00", "style"],
		["flowchart TD\n A[A]\n classDef red fill:#f00", "classDef"],
		["flowchart TD\n A[A]\n class A red", "class"],
		["flowchart TD\n A[A]\n click A https://example.com", "click"],
		["flowchart TD\n A[A] --> B[B]\n linkStyle 0 stroke:red", "linkStyle"],
		["flowchart TD\n A[A] -.-> B[B]", "dotted"],
		["flowchart TD\n A[A] ==> B[B]", "thick"],
		["flowchart TD\n accTitle: Plan\n A[A]", "accTitle"],
		["%%{init: {\"theme\": \"dark\"}}%%\nflowchart TD\n A[A]", "directive"],
	] as const;
	for (const [source, reason] of cases) {
		const { tend, ctx, patches } = fixture([]);
		await expect(boardActions.boardMermaid.run(tend, { board: "sheet", namespace: "ns", source, x: 0, y: 0 }, ctx)).rejects.toThrow(reason);
		await expect(boardActions.boardFlowchart.run(tend, { board: "sheet", namespace: "ns", source, x: 0, y: 0 }, ctx)).rejects.toThrow(reason);
		await expect(boardActions.boardFlowchartRevise.run(tend, { board: "sheet", namespace: "ns", source }, ctx)).rejects.toThrow(reason);
		expect(patches).toHaveLength(0);
	}
});

test("a collision, bad namespace or out-of-bounds source refuses without a patch", async () => {
	const { patches, mermaid } = mermaidFixture([plan, { id: "ns:0:node:A", kind: "rect", x: 0, y: 600, w: 100, h: 40 }]);
	await expect(mermaid({ board: "sheet", source: "flowchart TD\n  A --> B", namespace: "ns", x: 0, y: 900 })).rejects.toThrow("collision: ns:0:node:A");
	await expect(mermaid({ board: "sheet", source: "flowchart TD\n A --> B", namespace: "9lives", x: 0, y: 900 })).rejects.toThrow("namespace");
	await expect(mermaid({ board: "sheet", source: "", namespace: "flow", x: 0, y: 900 })).rejects.toThrow("1–50,000 characters");
	await expect(mermaid({ board: "sheet", source: `pie\n${"x".repeat(BOARD_MAX_MERMAID_CHARS - 3)}`, namespace: "flow", x: 0, y: 900 })).rejects.toThrow("50,001");
	await expect(mermaid({ board: "sheet", source: "flowchart TD\n A --> B", namespace: "flow" })).rejects.toThrow("complete origin");
	expect(patches).toHaveLength(0);
});

const ledgerInput = {
	board: "sheet", namespace: "ledger",
	header: ["Finding", "Round 1"],
	rows: [[{ text: "Cache key ignores the tenant" }, { text: "fixed", color: "green" }]],
};

test("boardTable draws the table below an anchor as one grouped patch of square cells", async () => {
	const { tend, ctx, patches } = fixture();
	const answer = await boardActions.boardTable.run(tend, { ...ledgerInput, anchor: "plan", relation: "below", gap: 30 } as never, ctx);
	expect(patches).toHaveLength(1);
	expect(patches[0]).toMatchObject({ session: "session-1", board: "sheet" });
	expect(answer).toMatchObject({ basedOnRevision: 7, side: "below", origin: { x: plan.x, y: plan.y + plan.h + 30 } });
	expect(answer.ids).toEqual(["ledger:head:0", "ledger:head:1", "ledger:cell:0:0", "ledger:cell:0:1"]);
	const added = patches[0]!.ops.flatMap((op) => (op.op === "add" ? [op.shape] : []));
	expect(added.map((shape) => shape.kind)).toEqual(["rect", "rect", "rect", "rect"]);
	expect(added.map((shape) => shape.group)).toEqual(Array(4).fill("ledger:table"));
	expect(added[0]).toMatchObject({ text: "Finding", corners: "square" });
	expect(added[2]).toMatchObject({ text: "Cache key ignores the tenant", corners: "square" });
	expect(added[2]).not.toHaveProperty("color");
	expect(added[2]).not.toHaveProperty("fill");
	expect(added[3]).toMatchObject({ text: "fixed", color: "green", fill: "wash", corners: "square" });
	expect(Math.min(...added.map((shape) => ("y" in shape ? shape.y : Infinity)))).toBeGreaterThanOrEqual(plan.y + plan.h + 30);
});

test("boardTable takes the same origin and destination rules as the other board actions", async () => {
	const { tend, ctx, patches } = fixture();
	const table = (input: object) => boardActions.boardTable.run(tend, input as never, ctx);
	await expect(table(ledgerInput)).rejects.toThrow("complete origin");
	await expect(table({ ...ledgerInput, session: "session-2", x: 0, y: 600 })).rejects.toThrow("your own session");
	await expect(table({ ...ledgerInput, rows: [[{ text: "one cell" }]], x: 0, y: 600 })).rejects.toThrow("row 1 holds 1 cells");
	expect(patches).toHaveLength(0);
	const answer = await table({ ...ledgerInput, widths: [200, 80], x: 0, y: 600 });
	expect(answer.origin).toEqual({ x: 0, y: 600 });
	expect(boxes(patches[0]!).filter((box) => box.id.startsWith("ledger:cell:")).map((box) => box.w)).toEqual([200, 80]);
});

test("boardTable's schema takes rows of cells and refuses a colour the board does not have", () => {
	expect(() => validateActionInput(boardActions.boardTable.input, { ...ledgerInput, x: 0, y: 0 })).not.toThrow();
	expect(() => validateActionInput(boardActions.boardTable.input, {
		...ledgerInput, rows: [[{ text: "a" }, { text: "b", color: "red" }]], x: 0, y: 0,
	})).toThrow("color");
	expect(() => validateActionInput(boardActions.boardTable.input, { ...ledgerInput, rows: [["a", "b"]], x: 0, y: 0 })).toThrow();
});

test("boardPlace anchors on an html page and places below its stored height, past a shape already there", async () => {
	const page = { id: "page", kind: "html", x: 0, y: 0, w: 600, h: 900, html: "<h1>Long page</h1>" } as const;
	const taken = { id: "taken", kind: "rect", x: 0, y: 920, w: 200, h: 60, text: "Already here" } as const;
	const { tend, ctx, patches } = fixture([page, taken]);
	const answer = await boardActions.boardPlace.run(tend, { board: "sheet", id: "next", kind: "rect", text: "Next", anchor: "page", relation: "below", gap: 20, w: 120, h: 60 } as never, ctx);
	const placed = patches[0]!.ops[0]!;
	if (placed.op !== "add" || placed.shape.kind !== "rect") throw new Error("expected a box");
	expect(answer.side).toBe("below");
	expect(placed.shape.y).toBeGreaterThanOrEqual(page.y + page.h + 20);
	expect(placed.shape.y >= taken.y + taken.h + 20 || placed.shape.x >= taken.x + taken.w + 20).toBe(true);
});

test("boardPlace still anchors on a box and refuses an unknown or unframed anchor", async () => {
	const { tend, ctx, patches } = fixture();
	const place = (input: object) => boardActions.boardPlace.run(tend, input as never, ctx);
	await place({ board: "sheet", id: "under", kind: "rect", text: "Under", anchor: "plan", relation: "below", gap: 20, w: 120, h: 60 });
	expect(patches[0]!.ops[0]).toMatchObject({ shape: { x: plan.x, y: plan.y + plan.h + 20 } });
	await expect(place({ board: "sheet", id: "x", kind: "rect", text: "X", anchor: "missing", relation: "below", gap: 20, w: 120, h: 60 })).rejects.toThrow("exactly one anchor");
	await expect(place({ board: "sheet", id: "y", kind: "rect", text: "Y", anchor: "note", relation: "below", gap: 20, w: 120, h: 60 })).rejects.toThrow("html page");
	expect(patches).toHaveLength(1);
});

test("boardPlace says it takes a page as its anchor and that placement is one-time", () => {
	expect(boardActions.boardPlace.description).toContain("html page");
	expect(boardActions.boardPlace.description).toContain("one-time");
});
