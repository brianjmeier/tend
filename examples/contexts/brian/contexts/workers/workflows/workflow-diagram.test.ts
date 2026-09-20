import { expect, test } from "bun:test";

import { arrowHead, BOX, consumesOf, forkPath, PHONE, planLayout, planOrder, softPath, stackLayout } from "./workflow-diagram";
import type { WorkflowEdge, WorkflowNode, WorkflowRecord } from "../lib/workflow-record";

const node = (id: string, over: Partial<WorkflowNode> = {}): WorkflowNode => ({
	id, contextId: `wf-abc-${id}`, title: id[0]!.toUpperCase() + id.slice(1), directory: `/trees/${id}`, shape: `box-${id}`, prompt: `Do ${id}.`, actions: [], digest: "d1", activated: null, occupants: [], passed: [], ...over,
});
const edge = (from: string, to: string, over: Partial<WorkflowEdge> = {}): WorkflowEdge => ({ from, to, shape: `arrow-${from}-${to}`, drawn: "board", taken: [], ...over });

/* Research · Build · Review with the artboard's three edges: a move carrying
   `findings` into the prompt, a spawn carrying the `diff` into the workspace,
   a send mailing the `verdict` back. The record lists Review first, so the
   order the drawing settles on is the edges', not the record's. */
const grooming: WorkflowRecord = {
	owner: "w-1",
	board: "proof",
	name: "grooming workflow",
	nodes: [
		node("review", { consumes: ["diff"], produces: [{ name: "verdict", kind: "text", description: "One line." }] }),
		node("research", { produces: [{ name: "findings", kind: "text", description: "Every file, one line each." }] }),
		node("build", { consumes: ["findings", "verdict"], produces: [{ name: "diff", kind: "file", description: "The patch." }] }),
	],
	edges: [
		edge("research", "build", { via: "move", handoff: { name: "findings", inject: "prompt" } }),
		edge("build", "review", { via: "spawn", handoff: { name: "diff", inject: "workspace", path: ".tend/handoff/diff.patch" } }),
		edge("review", "build", { via: "send", handoff: { name: "verdict", inject: "mail" }, drawn: "workers" }),
	],
};

test("nodes stand left → right in the traversal edges' order; a send shapes nothing; a loop and a tie keep the record's order", () => {
	expect(planOrder(grooming).map((entry) => entry.id)).toEqual(["research", "build", "review"]);
	/* Two roots: the record's order breaks the tie. */
	const forked: WorkflowRecord = { ...grooming, nodes: [node("b"), node("a"), node("c")], edges: [edge("b", "c"), edge("a", "c")] };
	expect(planOrder(forked).map((entry) => entry.id)).toEqual(["b", "a", "c"]);
	/* A traversal loop cannot be ordered: the record's order stands. */
	const looped: WorkflowRecord = { ...grooming, nodes: [node("a"), node("b")], edges: [edge("a", "b"), edge("b", "a")] };
	expect(planOrder(looped).map((entry) => entry.id)).toEqual(["a", "b"]);
	/* An edge naming a node the record lacks is ignored, not a crash. */
	expect(planOrder({ ...grooming, edges: [...grooming.edges, edge("build", "ghost")] }).map((entry) => entry.id)).toEqual(["research", "build", "review"]);
});

test("ports: one per consumed name with its kind, where it lands and from whom; produces in declared order, stepped down the edge", () => {
	const build = grooming.nodes.find((entry) => entry.id === "build")!;
	expect(consumesOf(grooming, build)).toEqual([
		{ name: "findings", kind: "text", y: BOX.port, inject: "prompt", from: grooming.nodes[1] },
		{ name: "verdict", kind: "text", y: BOX.port + BOX.portStep, inject: "mail", from: grooming.nodes[0] },
	]);
	const review = grooming.nodes[0]!;
	expect(consumesOf(grooming, review)).toEqual([{ name: "diff", kind: "file", y: BOX.port, inject: "workspace", path: ".tend/handoff/diff.patch", from: grooming.nodes[2] }]);
	/* A consumed name no edge brings: a port all the same, a text by default. */
	expect(consumesOf({ ...grooming, edges: [] }, review)).toEqual([{ name: "diff", kind: "file", y: BOX.port }]);
});

test("the flow layout: boxes evenly spaced on one row; straight, fork and loop routes chosen by via and direction; marks and labels ride each", () => {
	const layout = planLayout(grooming);
	expect(layout.width).toBe(BOX.pad * 2 + 3 * BOX.w + 2 * BOX.gap);
	expect(layout.height).toBe(BOX.top + BOX.h + 36);
	expect(layout.nodes.map((placed) => [placed.node.id, placed.x, placed.y])).toEqual([
		["research", BOX.pad, BOX.top],
		["build", BOX.pad + BOX.w + BOX.gap, BOX.top],
		["review", BOX.pad + 2 * (BOX.w + BOX.gap), BOX.top],
	]);
	const [move, spawn, send] = layout.routes;
	const y1 = BOX.top + BOX.port, y2 = y1 + BOX.portStep;
	const right = (index: number) => BOX.pad + index * (BOX.w + BOX.gap) + BOX.w + 6;
	const left = (index: number) => BOX.pad + index * (BOX.w + BOX.gap) - 8;
	expect([move!.via, move!.shape, move!.points]).toEqual(["move", "straight", [[right(0), y1], [left(1), y1]]]);
	expect(move!.mark).toEqual([(right(0) + left(1)) / 2, y1]);
	expect(move!.label).toEqual({ x: (right(0) + left(1)) / 2, y: y1, inline: false });
	expect([spawn!.via, spawn!.shape, spawn!.points]).toEqual(["spawn", "fork", [[right(1), y1], [left(2), y1]]]);
	expect(spawn!.mark).toEqual([right(1) + 8, y1]);
	/* The send runs back: down from Review's port, along under the boxes, up into Build's second port. */
	const under = BOX.top + BOX.h + 18;
	expect([send!.via, send!.shape, send!.points]).toEqual(["send", "loop", [[right(2), y1], [right(2), under], [left(1) - 20, under], [left(1) - 20, y2], [left(1), y2]]]);
	expect(send!.label).toEqual({ x: (right(2) + left(1) - 20) / 2, y: under, inline: true });
	expect(send!.mark).toEqual([(right(2) + left(1) - 20) / 2, under]);
});

test("a fifth node wraps to a second row and an edge across rows routes through the row gap", () => {
	const five: WorkflowRecord = {
		...grooming,
		nodes: ["a", "b", "c", "d", "e"].map((id) => node(id)),
		edges: [edge("a", "b"), edge("b", "c"), edge("c", "d"), edge("d", "e")],
	};
	const layout = planLayout(five);
	expect(layout.nodes.map((placed) => [placed.x, placed.y])).toEqual([
		[BOX.pad, BOX.top],
		[BOX.pad + (BOX.w + BOX.gap), BOX.top],
		[BOX.pad + 2 * (BOX.w + BOX.gap), BOX.top],
		[BOX.pad + 3 * (BOX.w + BOX.gap), BOX.top],
		[BOX.pad, BOX.top + BOX.h + BOX.rowGap],
	]);
	expect(layout.height).toBe(BOX.top + 2 * BOX.h + BOX.rowGap + 36);
	const across = layout.routes[3]!;
	expect(across.shape).toBe("loop");
	expect(across.points[2]![1]).toBe(BOX.top + BOX.h + BOX.rowGap / 2);
	expect(across.points[across.points.length - 1]).toEqual([BOX.pad - 8, BOX.top + BOX.h + BOX.rowGap + BOX.port]);
});

test("the phone's stack: boxes down one spine the frame's width; an adjacent edge rides the spine, any other the right margin", () => {
	const layout = stackLayout(grooming, 358);
	const w = 358 - PHONE.margin;
	expect(layout.width).toBe(358);
	expect(layout.nodes.map((placed) => [placed.node.id, placed.x, placed.y, placed.w])).toEqual([
		["research", PHONE.x, PHONE.top, w],
		["build", PHONE.x, PHONE.top + PHONE.h + PHONE.gap, w],
		["review", PHONE.x, PHONE.top + 2 * (PHONE.h + PHONE.gap), w],
	]);
	expect(layout.height).toBe(PHONE.top + 2 * (PHONE.h + PHONE.gap) + PHONE.h + 36);
	const cx = PHONE.x + w - 46, rx = PHONE.x + w + 12;
	const [move, spawn, send] = layout.routes;
	const bottom = (index: number) => PHONE.top + index * (PHONE.h + PHONE.gap) + PHONE.h;
	const buildTop = PHONE.top + PHONE.h + PHONE.gap;
	expect([move!.shape, move!.points, move!.mark]).toEqual(["spine", [[cx, bottom(0) + 2], [cx, buildTop - 8]], [cx, bottom(0) + PHONE.gap / 2]]);
	expect([spawn!.shape, spawn!.mark]).toEqual(["spine", [cx, bottom(1) + 10]]);
	expect([send!.shape, send!.points]).toEqual(["margin", [[cx, bottom(2) + 2], [cx, bottom(2) + 18], [rx, bottom(2) + 18], [rx, buildTop + 36], [PHONE.x + w + 8, buildTop + 36]]]);
	expect(send!.mark).toEqual([rx, (bottom(2) + 18 + buildTop + 36) / 2]);
	/* Labels sit under the box the edge leaves; two edges leaving one box stack. */
	expect(layout.routes.map((route) => route.label.y)).toEqual([bottom(0) + 12, bottom(1) + 12, bottom(2) + 12]);
	/* Too narrow a frame still draws a box a finger can read. */
	expect(stackLayout(grooming, 100).nodes[0]!.w).toBe(200);
});

test("marks: the board's open tip follows the last distinct segment; soft corners round every turn; the fork branches off its root", () => {
	expect(arrowHead([[0, 0], [10, 0]])).toBe("M1.0 4.0 L10.0 0.0 L1.0 -4.0");
	/* A coincident terminal waypoint is skipped, as board-geometry does. */
	expect(arrowHead([[0, 0], [10, 0], [10, 0]])).toBe("M1.0 4.0 L10.0 0.0 L1.0 -4.0");
	expect(arrowHead([[5, 5]])).toBe("");
	expect(softPath([[0, 0], [20, 0]])).toBe("M0 0 L20 0");
	expect(softPath([[0, 0], [20, 0], [20, 20]])).toBe("M0 0 L14 0 Q20 0 20 6 L20 20");
	expect(softPath([])).toBe("");
	expect(forkPath([10, 5])).toBe("M10 5 q6 0 9 6 l6 10");
	expect(forkPath([10, 5], true)).toBe("M10 5 q0 6 -6 9 l-10 6");
});
