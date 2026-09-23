import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BoardOp, BoardPatchInput } from "../../../tend/src/handle";
import type { ActionProps, Tend } from "../../../tend/src/index";

import { boardDrawingBounds } from "../../../boards/src/board-fit";
import { BOARD_MAX_MERMAID_CHARS } from "../../../boards/src/board-geometry";
import { boardActions } from "./board-actions";
import { readFlowchart } from "./mermaid-reader";

type Shape = Extract<BoardOp, { op: "add" }>["shape"];

const plan = { id: "plan", kind: "rect", x: 100, y: 100, w: 200, h: 80, text: "Plan" } as const;
const note = { id: "note", kind: "text", x: -400, y: 0, text: "By hand" } as const;

const fixture = (shapes: readonly Shape[] = [plan, note]) => {
	const patches: BoardPatchInput[] = [];
	const tend = {
		board: {
			read: async () => ({ boards: { sheet: { revision: 7, shapes: [...shapes] } } }),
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
	/* Centring uses the laid-out extent of the diagram, not one box. */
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
	/* The reported origin is the boxes', which sits below the bends the anchor had to clear. */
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

test("boardPlace keeps clear of a note beside the anchor and says which side it used (BD-31)", async () => {
	const { tend, ctx, patches } = fixture([plan, { id: "aside", kind: "text", x: 310, y: 120, text: "an aside the user wrote" }]);
	const answer = await boardActions.boardPlace.run(tend, { board: "sheet", id: "next", kind: "rect", text: "Next", anchor: "plan", relation: "rightOf", gap: 20, w: 120, h: 60 } as never, ctx);
	expect(answer.side).toBe("rightOf");
	const placed = patches[0]!.ops[0]!;
	if (placed.op !== "add" || placed.shape.kind !== "rect") throw new Error("expected a box");
	/* Moved down past the note, the gap from it: nearer than past its end. */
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

/** A chain whose node IDs can all be renamed at once, so one revision rebuilds the whole drawing. */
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

/* BD-53: boardMermaid puts any Mermaid on the board. A flowchart goes
   native, exactly as boardFlowchart draws it; every other type — and a
   flowchart the native reader cannot keep whole — goes in as one diagram
   shape that keeps its source. The kit never loads Mermaid, so every answer
   says where an error would show. */
const fixtureDirectory = join(import.meta.dir, "../../../boards/src/board-mermaid-fixtures");
const typeRows: { id: string; fixture: string; board: "native" | "diagram" | "refused" }[] =
	JSON.parse(readFileSync(join(fixtureDirectory, "types.json"), "utf8"));
const fixtureSource = (id: string) => readFileSync(join(fixtureDirectory, typeRows.find((row) => row.id === id)!.fixture), "utf8");
const NOTE = "Tend cannot check Mermaid syntax. It draws on the person's screen, where an error shows on the shape.";
const sequence = "sequenceDiagram\r\n\tAgent->>Daemon: board.patch  \r\n\tDaemon-->>Agent: revision\r\n";
const refusalOf = (source: string): string => {
	try {
		readFlowchart(source);
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error("expected the reader to refuse");
};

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
		expect(answer).toEqual({ kept: "native", ...expected, note: NOTE });
	}
});

test("a sequence diagram becomes one diagram shape at the origin given, its source untouched", async () => {
	const { patches, mermaid } = mermaidFixture();
	const answer = await mermaid({ board: "sheet", source: sequence, namespace: "flow", x: 400, y: 50 });
	const shape = { id: "flow", kind: "mermaid", x: 400, y: 50, w: 640, h: 400, source: sequence } as const;
	expect(patches).toEqual([{ session: "session-1", board: "sheet", ops: [{ op: "add", shape }] }]);
	const { result, ...rest } = answer;
	expect(rest).toEqual({ kept: "diagram", basedOnRevision: 7, id: "flow", x: 400, y: 50, w: 640, h: 400, note: NOTE });
	expect(result).toEqual({ revision: 8 } as never);
});

test("a diagram lands beside an anchor by its own size, aligned as asked, and keeps clear of what is drawn", async () => {
	const { patches, mermaid } = mermaidFixture();
	const answer = await mermaid({ board: "sheet", source: sequence, namespace: "flow", anchor: "plan", relation: "rightOf", gap: 30, alignment: "center", w: 320, h: 200 });
	expect(answer).toMatchObject({ kept: "diagram", x: plan.x + plan.w + 30, y: plan.y + (plan.h - 200) / 2, w: 320, h: 200, side: "rightOf" });
	expect(patches[0]!.ops[0]).toEqual({ op: "add", shape: { id: "flow", kind: "mermaid", x: plan.x + plan.w + 30, y: plan.y + (plan.h - 200) / 2, w: 320, h: 200, source: sequence } });

	/* An absolute origin on top of a box moves past it, the way a flowchart block does. */
	const occupied = mermaidFixture();
	const moved = await occupied.mermaid({ board: "sheet", source: sequence, namespace: "flow", x: plan.x, y: plan.y });
	if (moved.kept !== "diagram") throw new Error("expected a diagram shape");
	expect(moved.x).toBe(plan.x);
	expect(moved.y).toBeGreaterThanOrEqual(plan.y + plan.h);
});

test("a diagram may be the anchor of the next one", async () => {
	const diagram: Shape = { id: "first", kind: "mermaid", x: 0, y: 0, w: 640, h: 400, source: "pie\n" };
	const { mermaid } = mermaidFixture([diagram]);
	const answer = await mermaid({ board: "sheet", source: "gantt\n", namespace: "second", anchor: "first", relation: "below", gap: 40 });
	expect(answer).toMatchObject({ kept: "diagram", x: 0, y: 440, side: "below" });
});

test("a flowchart the native reader refuses goes in whole as a diagram shape, and the answer says why", async () => {
	for (const source of [
		"flowchart TD\n  subgraph Client\n    A --> B\n  end",
		fixtureSource("flowchart-v2"),
		fixtureSource("flowchart-elk"),
		`flowchart TD\n  A --> B\n%% ${"x".repeat(32_800)}`,
	]) {
		const { patches, mermaid } = mermaidFixture();
		const answer = await mermaid({ board: "sheet", source, namespace: "kept", x: 0, y: 200 });
		expect(answer).toMatchObject({ kept: "diagram", because: refusalOf(source), id: "kept", note: NOTE });
		expect(patches).toHaveLength(1);
		expect(patches[0]!.ops).toEqual([{ op: "add", shape: { id: "kept", kind: "mermaid", x: 0, y: 200, w: 640, h: 400, source } }]);
	}
});

test("as: diagram keeps a flowchart whole", async () => {
	const { patches, mermaid } = mermaidFixture();
	const source = "flowchart TD\n  A --> B";
	const answer = await mermaid({ board: "sheet", source, namespace: "whole", x: 0, y: 200, as: "diagram" });
	expect(answer).toMatchObject({ kept: "diagram", id: "whole" });
	expect(answer).not.toHaveProperty("because");
	expect(patches[0]!.ops).toEqual([{ op: "add", shape: { id: "whole", kind: "mermaid", x: 0, y: 200, w: 640, h: 400, source } }]);
});

test("every type in the table goes where its row says, its source byte for byte", async () => {
	for (const row of typeRows) {
		const { patches, mermaid } = mermaidFixture([]);
		const source = readFileSync(join(fixtureDirectory, row.fixture), "utf8");
		const answer = await mermaid({ board: "sheet", source, namespace: "d", x: 0, y: 0 });
		expect([row.id, answer.kept]).toEqual([row.id, row.board === "native" ? "native" : "diagram"]);
		if (answer.kept === "diagram") {
			const added = patches[0]!.ops[0]!;
			expect(added.op === "add" && added.shape.kind === "mermaid" ? added.shape.source : undefined).toBe(source);
		}
	}
});

test("a collision, a bad namespace, a bad size or a source out of bounds refuses, and nothing is patched", async () => {
	const { patches, mermaid } = mermaidFixture([plan, { id: "ns:0:node:A", kind: "rect", x: 0, y: 600, w: 100, h: 40 }]);
	await expect(mermaid({ board: "sheet", source: sequence, namespace: "plan", x: 0, y: 900 })).rejects.toThrow("collision: plan");
	/* A native flowchart's own refusal is not a reason to fall back: it propagates. */
	await expect(mermaid({ board: "sheet", source: "flowchart TD\n  A --> B", namespace: "ns", x: 0, y: 900 })).rejects.toThrow("collision: ns:0:node:A");
	await expect(mermaid({ board: "sheet", source: sequence, namespace: "9lives", x: 0, y: 900 })).rejects.toThrow("namespace");
	await expect(mermaid({ board: "sheet", source: sequence, namespace: "flow", x: 0, y: 900, w: 0 })).rejects.toThrow("above 0");
	await expect(mermaid({ board: "sheet", source: "", namespace: "flow", x: 0, y: 900 })).rejects.toThrow("1–50,000 characters");
	await expect(mermaid({ board: "sheet", source: `pie\n${"x".repeat(BOARD_MAX_MERMAID_CHARS - 3)}`, namespace: "flow", x: 0, y: 900 })).rejects.toThrow("50,001");
	await expect(mermaid({ board: "sheet", source: sequence, namespace: "flow" })).rejects.toThrow("complete origin");
	expect(patches).toHaveLength(0);
});
