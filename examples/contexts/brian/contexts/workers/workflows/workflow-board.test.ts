/**
 * The unit's own shapes on the board (workflows design v4 §3) and rule 2
 * amended (§2): the frame around the node boxes with the workflow's name,
 * the owner card beside it linked while the owner is home, neither added
 * back once Brian removed it, and an arrow's via as its text only where
 * Brian left none and the crossing is not a plain move.
 */
import { describe, expect, test } from "bun:test";

import type { LifeState } from "tend/kit";

import { captionShapeId, frameOps, frameShapeId, nodeColour, ownerOps, ownerShapeId, unitOps, workflowOps, type BoardColor } from "../lib/workflow-board";
import { nodeLife } from "./workflow-panel";
import { isFailure, isRunning, nodeState, type NodeState } from "../lib/workflow-plan";
import type { WorkflowNode, WorkflowRecord } from "../lib/workflow-record";

const node = (id: string, shape: string, over: Partial<WorkflowNode> = {}): WorkflowNode => ({ id, contextId: `wf-x-${id}`, title: id, directory: `/w/${id}`, shape, prompt: "…", actions: [], digest: "d", activated: null, occupants: [], passed: [], ...over });
const record = (over: Partial<WorkflowRecord> = {}): WorkflowRecord => ({
	owner: "w-extract",
	board: "proof",
	name: "grooming",
	nodes: [node("research", "b1"), node("build", "b2")],
	edges: [{ from: "research", to: "build", shape: "a1", drawn: "board", via: "spawn", taken: [] }],
	...over,
});
type Board = Parameters<typeof frameOps>[1];
const board = (shapes: readonly Board["shapes"][number][]): Board => ({ revision: 1, shapes: [...shapes], selection: [], name: "proof" }) as unknown as Board;
type Rect = Board["shapes"][number] & { kind: "rect"; x: number; y: number; w: number; h: number };
const boxes: readonly Rect[] = [
	{ id: "b1", kind: "rect", x: 100, y: 200, w: 200, h: 96, text: "Research", color: "muted" },
	{ id: "b2", kind: "rect", x: 400, y: 200, w: 200, h: 96, text: "Build", color: "muted" },
];

describe("rule 3, said once", () => {
	test("a node's state — working, failed, done, pending — is read once from its occupants and stays; the board's colour and the desk's dot are its two spellings; running is the hosted digest matching the tree", () => {
		const stay = (outcome?: string) => ({ session: "s", enteredAt: "t", leftAt: "t", messageRevisionAt: { entered: 1 }, ...(outcome === undefined ? {} : { outcome }) });
		const cases: [WorkflowNode, NodeState, BoardColor, LifeState][] = [
			[node("a", "b1", { occupants: ["s"], passed: [stay("failed")] }), "working", "accent", "working"],
			[node("a", "b1", { passed: [stay("done"), stay("Failed: tests red")] }), "failed", "brick", "broken"],
			[node("a", "b1", { passed: [stay("done"), stay()] }), "done", "green", "settled"],
			[node("a", "b1"), "pending", "muted", "resting"],
		];
		for (const [each, state, colour, dot] of cases) {
			expect(nodeState(each)).toBe(state);
			expect(nodeColour(each)).toBe(colour);
			expect(nodeLife(each)).toEqual({ headline: state, dot });
		}
		expect([isFailure(stay("failed")), isFailure(stay("FAILURE")), isFailure(stay("unfailing")), isFailure(stay())]).toEqual([true, true, false, false]);
		expect(isRunning(node("a", "b1", { activated: { digest: "d", fingerprint: "fp", revision: 1 } }))).toBe(true);
		expect(isRunning(node("a", "b1", { activated: { digest: "old", fingerprint: "fp", revision: 1 } }))).toBe(false);
		expect(isRunning(node("a", "b1"))).toBe(false);
	});
});

describe("the frame", () => {
	test("is added once, behind everything, around the node boxes, with the name as a caption at its top-left, muted; re-fitted when the boxes moved; left alone when it fits", () => {
		const first = frameOps(record(), board(boxes));
		expect(first).toEqual([
			{ op: "add", at: 0, shape: { id: frameShapeId(record()), kind: "rect", x: 72, y: 172, w: 556, h: 152, color: "muted" } },
			{ op: "add", at: 1, shape: { id: captionShapeId(record()), kind: "text", x: 84, y: 178, text: "grooming", color: "muted", size: "s" } },
		]);
		const held = record({ frame: { shape: frameShapeId(record()) } });
		const frame = { id: frameShapeId(record()), kind: "rect" as const, x: 72, y: 172, w: 556, h: 152, color: "muted" as const };
		const caption = { id: captionShapeId(record()), kind: "text" as const, x: 84, y: 178, text: "grooming", color: "muted" as const, size: "s" as const };
		expect(frameOps(held, board([frame, caption, ...boxes]))).toEqual([]);
		const moved = board([frame, caption, { ...boxes[0]!, y: 150 }, { ...boxes[1]!, x: 500 }]);
		expect(frameOps(held, moved)).toEqual([
			{ op: "set", id: frameShapeId(record()), fields: { x: 72, y: 122, w: 656, h: 202 } },
			{ op: "set", id: captionShapeId(record()), fields: { x: 84, y: 128, text: "grooming" } },
		]);
	});
	test("is never added back: gone from the board while the record names it, or marked removed", () => {
		expect(frameOps(record({ frame: { shape: frameShapeId(record()) } }), board(boxes))).toEqual([]);
		expect(frameOps(record({ frame: "removed" }), board(boxes))).toEqual([]);
		expect(frameOps(record(), board([]))).toEqual([]);
	});
});

describe("the owner card", () => {
	test("stands beside the frame, linked to the owner while it is home, unlinked while it stands in a node; never added back once removed", () => {
		const home = record();
		expect(ownerOps(home, board(boxes))).toEqual([
			{ op: "add", shape: { id: ownerShapeId(home), kind: "rect", x: 72, y: 348, w: 168, h: 56, text: "owner", color: "muted" } },
			{ op: "link", id: ownerShapeId(home), session: "w-extract" },
		]);
		const standing = record({ nodes: [node("research", "b1"), node("build", "b2", { occupants: ["w-extract"] })], ownerCard: { shape: ownerShapeId(home) } });
		const withCard = board([...boxes, { id: ownerShapeId(home), kind: "rect", x: 72, y: 348, w: 168, h: 56, text: "owner", color: "muted", link: { session: "w-extract" } }]);
		expect(ownerOps(standing, withCard)).toEqual([{ op: "unlink", id: ownerShapeId(home) }]);
		expect(ownerOps(record({ ownerCard: { shape: ownerShapeId(home) } }), withCard)).toEqual([]);
		expect(ownerOps(record({ ownerCard: { shape: ownerShapeId(home) } }), board(boxes))).toEqual([]);
		expect(ownerOps(record({ ownerCard: "removed" }), board(boxes))).toEqual([]);
		expect(unitOps(record({ frame: "removed", ownerCard: "removed" }), board(boxes))).toEqual([]);
	});
});

describe("rule 2, amended", () => {
	test("a spawn or send arrow with no text of Brian's gets its via as text; a move arrow stays bare; Brian's text stands", () => {
		const bare = board([...boxes, { id: "a1", kind: "arrow", from: "b1", to: "b2", route: "auto" }]);
		expect(workflowOps(record(), bare)).toEqual([{ op: "set", id: "a1", fields: { text: "spawn" } }]);
		expect(workflowOps(record({ edges: [{ from: "research", to: "build", shape: "a1", drawn: "board", via: "send", taken: [] }] }), bare)).toEqual([{ op: "set", id: "a1", fields: { text: "send" } }]);
		expect(workflowOps(record({ edges: [{ from: "research", to: "build", shape: "a1", drawn: "board", taken: [] }] }), bare)).toEqual([]);
		const titled = board([...boxes, { id: "a1", kind: "arrow", from: "b1", to: "b2", route: "auto", text: "hand it over" }]);
		expect(workflowOps(record(), titled)).toEqual([]);
	});
});
