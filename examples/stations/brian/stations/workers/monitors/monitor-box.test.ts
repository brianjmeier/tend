import { expect, test } from "bun:test";

import type { BoardOp, BoardPatchInput, BoardReadAnswer, BoardReadBoard, BoardReadInput } from "tend";

type BoardShape = Extract<BoardReadBoard, { shapes: unknown }>["shapes"][number];

import type { MonitorFact } from "./monitor-facts";
import { createMonitorBoxes, MONITOR_BOX_SHAPE } from "./monitor-box";

const OWNER = "sess-owner";

const fact = (name: string, changes: Partial<MonitorFact> = {}): MonitorFact => ({
	id: name, name, enabled: true, status: "ok", summary: null, at: null, runs: 0, ran: null, failures: 0,
	alertedAt: null, firedAt: null, next: null, when: "on a change", then: "mail", recent: [],
	...changes,
});

type Held = { revision: number; name: string; shapes: BoardShape[] };

const boardWorld = (boards: Record<string, Held> = {}) => {
	const patches: BoardPatchInput[] = [];
	const apply = (board: Held, op: BoardOp): void => {
		if (op.op === "rename") board.name = op.name;
		if (op.op === "add") board.shapes.push(op.shape);
		if (op.op === "remove") board.shapes = board.shapes.filter((shape) => shape.id !== op.id);
		if (op.op === "replace") board.shapes = board.shapes.map((shape) => (shape.id === op.shape.id ? op.shape : shape));
		if (op.op === "set") board.shapes = board.shapes.map((shape) => (shape.id === op.id ? ({ ...shape, ...op.fields } as BoardShape) : shape));
	};
	const tend = {
		board: {
			read: async (input?: BoardReadInput): Promise<BoardReadAnswer> => {
				if (input?.session !== OWNER) throw new Error("Read the owner's boards only.");
				return { owner: { session: OWNER }, boards: Object.fromEntries(Object.entries(boards).map(([id, board]) => [id, structuredClone(board)])) };
			},
			patch: async (input: BoardPatchInput) => {
				patches.push(input);
				const board = boards[input.board] ?? (input.create === true ? (boards[input.board] = { revision: 0, name: "", shapes: [] }) : undefined);
				if (board === undefined) throw new Error(`No board ${input.board}.`);
				if (input.expectedRevision !== undefined && input.expectedRevision !== board.revision) throw new Error("revision moved");
				for (const op of input.ops) apply(board, op);
				board.revision += 1;
				return {};
			},
		},
	};
	const box = (): (BoardShape & { kind: "html" }) | undefined =>
		Object.values(boards).flatMap((board) => board.shapes).find((shape): shape is BoardShape & { kind: "html" } => shape.id === MONITOR_BOX_SHAPE && shape.kind === "html");
	return { tend, boards, patches, box };
};

const agentNote = { id: "note", kind: "rect", x: 0, y: 0, w: 300, h: 200, drawnBy: OWNER } as BoardShape & { x: number; w: number };

test("a worker with two monitors gets a Monitors box drawn by Workers, alerting first, each with when and then, its last check, its next check and whether it fired", async () => {
	const w = boardWorld({ plan: { revision: 3, name: "Plan", shapes: [structuredClone(agentNote)] } });
	const boxes = createMonitorBoxes({ drawnBy: "workers" });
	await boxes.keep(w.tend, {
		[OWNER]: [
			fact("lint", { status: "ok", summary: "2 checks pending", at: "2026-10-27T14:01:20.000Z", next: "2026-10-27T14:01:50.000Z" }),
			fact("CI green #4101", { status: "alert", summary: "all checks passed", at: "2026-10-27T14:02:00.000Z", firedAt: "2026-10-27T14:02:00.000Z", alertedAt: "2026-10-27T14:02:00.000Z", when: "when it turns alert" }),
		],
	}, [OWNER]);
	const box = w.box()!;
	expect(box).toMatchObject({ drawnBy: "workers", kind: "html" });
	const html = box.html;
	expect(html).toContain("<h1>Monitors");
	expect(html.indexOf("CI green #4101")).toBeLessThan(html.indexOf("lint"));
	expect(html).toMatch(/is-warn[^<]*">alerting</);
	expect(html).toContain("When: when it turns alert · Then: wake the worker");
	expect(html).toContain("2 checks pending · checked 14:01 UTC");
	expect(html).toContain("next check 14:01 UTC");
	expect(html).toContain("fired 14:02 UTC, woke the worker");
	expect(html).toContain(">waiting<");
});

test("the box orders alerting, then active, then paused, and says paused, off and failing N×", async () => {
	const w = boardWorld();
	await createMonitorBoxes({ drawnBy: "workers" }).keep(w.tend, {
		[OWNER]: [fact("held", { status: "paused" }), fact("done", { status: "disabled", enabled: false }), fact("quiet"), fact("broken", { status: "error", failures: 2 })],
	}, [OWNER]);
	const html = w.box()!.html;
	const at = (name: string): number => html.indexOf(`<strong>${name}</strong>`);
	expect(at("broken")).toBeLessThan(at("quiet"));
	expect(at("quiet")).toBeLessThan(at("held"));
	expect(at("quiet")).toBeLessThan(at("done"));
	expect(html).toContain("failing 2×");
	expect(html).toContain(">paused<");
	expect(html).toContain(">off<");
});

test("a run that changes a monitor redraws the box once; a run that changes nothing draws nothing", async () => {
	const w = boardWorld();
	const boxes = createMonitorBoxes({ drawnBy: "workers" });
	const first = { [OWNER]: [fact("ci", { summary: "pending", at: "2026-10-27T14:00:00.000Z" })] };
	await boxes.keep(w.tend, first, [OWNER]);
	await boxes.keep(w.tend, first, [OWNER]);
	expect(w.patches).toHaveLength(1);
	await boxes.keep(w.tend, { [OWNER]: [fact("ci", { summary: "green", at: "2026-10-27T14:00:30.000Z" })] }, [OWNER]);
	expect(w.patches).toHaveLength(2);
	expect(w.box()!.html).toContain("green");
});

test("the box goes beside the agent's drawings without touching them, keeps the place it was moved to, and comes back after the agent deletes it on the next change", async () => {
	const w = boardWorld({ plan: { revision: 3, name: "Plan", shapes: [structuredClone(agentNote)] } });
	const boxes = createMonitorBoxes({ drawnBy: "workers" });
	await boxes.keep(w.tend, { [OWNER]: [fact("ci", { summary: "one" })] }, [OWNER]);
	const placed = w.box()!;
	expect(placed.x).toBeGreaterThanOrEqual(agentNote.x + agentNote.w);
	expect(w.boards.plan!.shapes.find((shape) => shape.id === "note")).toEqual(agentNote);

	w.boards.plan!.shapes = w.boards.plan!.shapes.map((shape) => (shape.id === MONITOR_BOX_SHAPE ? ({ ...shape, x: 900, y: 600 } as BoardShape) : shape));
	await boxes.keep(w.tend, { [OWNER]: [fact("ci", { summary: "two" })] }, [OWNER]);
	expect(w.box()).toMatchObject({ x: 900, y: 600 });
	expect(w.box()!.html).toContain("two");

	w.boards.plan!.shapes = w.boards.plan!.shapes.filter((shape) => shape.id !== MONITOR_BOX_SHAPE);
	await boxes.keep(w.tend, { [OWNER]: [fact("ci", { summary: "two" })] }, [OWNER]);
	expect(w.box()).toBeUndefined();
	await boxes.keep(w.tend, { [OWNER]: [fact("ci", { summary: "three" })] }, [OWNER]);
	expect(w.box()!.html).toContain("three");
	expect(w.boards.plan!.shapes.find((shape) => shape.id === "note")).toEqual(agentNote);
});

test("a worker with no board yet gets a Monitors board for its box", async () => {
	const w = boardWorld();
	await createMonitorBoxes({ drawnBy: "workers" }).keep(w.tend, { [OWNER]: [fact("ci")] }, [OWNER]);
	expect(w.patches[0]).toMatchObject({ session: OWNER, create: true });
	expect(Object.values(w.boards)[0]!.name).toBe("Monitors");
});

test("removing the last monitor removes the box and leaves the agent's drawings", async () => {
	const w = boardWorld({ plan: { revision: 3, name: "Plan", shapes: [structuredClone(agentNote)] } });
	const boxes = createMonitorBoxes({ drawnBy: "workers" });
	await boxes.keep(w.tend, { [OWNER]: [fact("ci")] }, [OWNER]);
	expect(w.box()).toBeDefined();
	await boxes.keep(w.tend, {}, [OWNER]);
	expect(w.box()).toBeUndefined();
	expect(w.boards.plan!.shapes).toEqual([agentNote]);
	await boxes.keep(w.tend, {}, [OWNER]);
	expect(w.patches).toHaveLength(2);
});

test("a monitor's name and summary are escaped in the box", async () => {
	const w = boardWorld();
	await createMonitorBoxes({ drawnBy: "workers" }).keep(w.tend, { [OWNER]: [fact("<b>x</b>", { summary: "a & <script>" })] }, [OWNER]);
	expect(w.box()!.html).not.toContain("<script>");
	expect(w.box()!.html).toContain("&lt;b&gt;x&lt;/b&gt;");
});

test("a board that refuses the box is tried again on the next pass, and other workers still get theirs", async () => {
	const w = boardWorld();
	const boxes = createMonitorBoxes({ drawnBy: "workers" });
	const patch = w.tend.board.patch;
	let refusing = true;
	w.tend.board.patch = async (input) => {
		if (refusing) throw new Error("A board holds 2000 shapes.");
		return patch(input);
	};
	await boxes.keep(w.tend, { [OWNER]: [fact("ci")], "sess-other": [fact("lint")] }, ["sess-other", OWNER]);
	expect(w.box()).toBeUndefined();
	refusing = false;
	await boxes.keep(w.tend, { [OWNER]: [fact("ci")] }, [OWNER]);
	expect(w.box()!.html).toContain("ci");
});
