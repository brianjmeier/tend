import { expect, test } from "bun:test";
import type { ActionProps, BoardOp, BoardPatchInput, Tend } from "tend";

import { boardActions } from "./board-actions";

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

test("an agent may not draw on another session's board", async () => {
	const { flowchart } = fixture();
	await expect(flowchart({ board: "sheet", session: "session-2", source: "flowchart TD\nA[One]", namespace: "ns", x: 0, y: 0 }))
		.rejects.toThrow("your own session");
});
