import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local, type ActionProps, type BoardOp, type Tend } from "tend";
import { zellij } from "tend/terminals";

import type { RosterEntry } from "../lib/roster-entry";
import { workflowActions } from "./workflow-actions";
import { arrowShapeId, captionShapeId, chipShapeId, frameShapeId, ownerShapeId, type BoardShape } from "./workflow-board";
import { nodeStationId, workflowRecords, type WorkflowRecord } from "./workflow-record";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-workflow-")); temps.push(path); return path; };

const OWNER = "sess-owner";
const box = (id: string, text: string | undefined, x = 0): BoardShape => ({ id, kind: "rect", x, y: 0, w: 160, h: 72, ...(text === undefined ? {} : { text }) } as BoardShape);
const arrow = (id: string, from: string, to: string): BoardShape => ({ id, kind: "arrow", from, to } as BoardShape);

/** The daemon's verbs as the workflow reaches them: a board that applies its patches, and counted hosts, moves and mail. */
const fakeTend = (shapes: BoardShape[]) => {
	const hosted: { directory: string; owner: { session: string; stationId: string }; expectedStationId: string }[] = [];
	const released: string[] = [];
	const moves: { id: string; to: string }[] = [];
	const mail: { id: string; body: string }[] = [];
	const replaced = (id: string, change: (shape: BoardShape) => BoardShape) => shapes.splice(0, shapes.length, ...shapes.map((shape) => (shape.id === id ? change(shape) : shape)));
	const apply = (op: BoardOp) => {
		if (op.op === "add") shapes.splice(op.at ?? shapes.length, 0, op.shape);
		if (op.op === "remove") shapes.splice(0, shapes.length, ...shapes.filter((shape) => shape.id !== op.id));
		if (op.op === "set") replaced(op.id, (shape) => ({ ...shape, ...op.fields }) as BoardShape);
		if (op.op === "link") replaced(op.id, (shape) => ({ ...shape, link: { session: op.session } }));
		if (op.op === "unlink") replaced(op.id, ({ link: _, ...rest }) => rest as BoardShape);
	};
	const tend = {
		board: {
			read: async (input: { board: string }) => ({ boards: { [input.board]: { revision: 1, shapes: [...shapes] } } }),
			patch: async (input: { ops: BoardOp[] }) => { for (const op of input.ops) apply(op); return {}; },
		},
		sessions: {
			move: async (id: string, to: string) => { moves.push({ id, to }); },
			send: async (input: { id: string; body: string }) => { mail.push(input); },
		},
		stations: {
			host: async (input: (typeof hosted)[number]) => { hosted.push(input); return { stationId: input.expectedStationId, fingerprint: "fp", revision: hosted.length }; },
			release: async (input: { stationId: string }) => { released.push(input.stationId); },
		},
	} as unknown as Tend<unknown, unknown>;
	return { tend, hosted, released, moves, mail, shapes, shape: (id: string) => shapes.find((shape) => shape.id === id) };
};

const props = (sessionId: string | null): ActionProps => ({
	machine: "local", id: "workers", title: "Workers", sessions: [], requests: [], asked: [],
	caller: sessionId === null ? { kind: "user" } : { kind: "agent", sessionId },
});

const worker = (slot: string, sessionId: string | undefined, over: Partial<RosterEntry> = {}): RosterEntry => ({
	slot, role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER, root: "slot-owner", goal: slot,
	...(sessionId === undefined ? {} : { sessionId }), workspace: { mode: "conversation" }, ...over,
});

const fixture = (shapes: BoardShape[] = [box("b1", "Research"), box("b2", "Build", 240), box("b3", "Review", 480), arrow("a1", "b1", "b2"), arrow("a2", "b2", "b3")]) => {
	const entries: RosterEntry[] = [];
	const records = workflowRecords({ root: join(temp(), "workflows") });
	const faked = fakeTend(shapes);
	const actions = workflowActions({ home: "workers", machine: local({ terminal: zellij() }), records, roster: { entries: async () => entries }, now: () => "2026-09-30T12:00:00.000Z" });
	const record = async (): Promise<WorkflowRecord> => (await records.read(OWNER))!;
	return { ...faked, entries, records, actions, record };
};

const stages = {
	board: "plan",
	name: "wheel fix",
	nodes: [
		{ id: "research", shape: "b1", prompt: "Name the files the change touches.", program: "claude-code", model: "opus", thinkingLevel: "high", produces: [{ name: "findings", kind: "text", description: "The files, one line each." }] },
		{ id: "build", shape: "b2", prompt: "Build what research named.", program: "codex", consumes: ["findings"] },
		{ id: "review", shape: "b3", prompt: "Review the diff." },
	],
	edges: [{ from: "research", to: "build", handoff: { name: "findings" } }],
};

/** A sub-Worker delegated into a node and landed there. */
const land = async (f: ReturnType<typeof fixture>, slot: string, session: string, node: string, from: string = OWNER) => {
	const delegation = await f.actions.delegating(props(from), { role: "background", node });
	f.entries.push(worker(slot, session, from === OWNER ? {} : { supervisor: from, origin: { kind: "session", sessionId: from } }));
	await f.actions.pend(f.tend, slot, delegation);
	return delegation;
};

test("defineWorkflow hosts one station per box for its orchestrator, titles from the labels, programs per node, edges from the drawn arrows, and draws the frame, muted boxes and the orchestrator card", async () => {
	const f = fixture();
	await expect(f.actions.defineWorkflow.run(f.tend, stages as never, props(null))).rejects.toThrow("Only an agent's session");
	await expect(f.actions.defineWorkflow.run(f.tend, { board: "plan", nodes: [] } as never, props(OWNER))).rejects.toThrow("1–12 nodes");
	await expect(f.actions.defineWorkflow.run(f.tend, { board: "plan", nodes: [{ id: "a", shape: "b1", prompt: "x", program: "gemini" }] } as never, props(OWNER))).rejects.toThrow('names the program "gemini"');
	await expect(f.actions.defineWorkflow.run(f.tend, { board: "plan", nodes: [{ id: "a", shape: "a1", prompt: "x" }] } as never, props(OWNER))).rejects.toThrow("is not a box");
	await expect(f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [{ from: "research", to: "review", handoff: { name: "findings" } }] } as never, props(OWNER))).rejects.toThrow("Draw an arrow");
	await expect(f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [{ from: "build", to: "review", handoff: { name: "diff" } }] } as never, props(OWNER))).rejects.toThrow('produces no "diff"');
	expect(f.hosted).toEqual([]);

	const answer = await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER)) as { nodes: { id: string; title: string; program?: string }[] };
	expect(answer.nodes).toEqual([{ id: "research", title: "Research", program: "claude-code" }, { id: "build", title: "Build", program: "codex" }, { id: "review", title: "Review" }]);
	expect(f.hosted.map((each) => [each.expectedStationId, each.owner])).toEqual(["research", "build", "review"].map((id) => [nodeStationId(OWNER, id), { session: OWNER, stationId: "workers" }]));
	const tree = readFileSync(join(f.hosted[0]!.directory, "tend.station.ts"), "utf8");
	expect(tree).toContain(`id: "${nodeStationId(OWNER, "research")}"`);
	expect(tree).toContain('["actions.workers.next","actions.workers.leave","actions.workers.delegate"]');
	expect(tree).toContain("machine: local({ terminal: zellij() })");

	const record = await f.record();
	expect(record.edges.map((edge) => [edge.from, edge.to, edge.shape, edge.handoff?.name])).toEqual([["research", "build", "a1", "findings"], ["build", "review", "a2", undefined]]);
	expect(["b1", "b2", "b3"].map((id) => f.shape(id)?.color)).toEqual(["muted", "muted", "muted"]);
	expect(f.shapes[0]!.id).toBe(frameShapeId(record));
	expect(f.shape(captionShapeId(record))).toMatchObject({ text: "wheel fix" });
	expect(f.shape(ownerShapeId(record))?.link).toEqual({ session: OWNER });
	expect(record.frame).toEqual({ shape: frameShapeId(record) });
});

test("delegate { node } starts on the node's program, model and effort unless named, lands in the node, is told its brief, and the box opens it", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await expect(f.actions.delegating(props(OWNER), { role: "frontline", node: "research" })).rejects.toThrow("background");
	await expect(f.actions.delegating(props(OWNER), { role: "background", node: "deploy" })).rejects.toThrow('no node "deploy"');
	expect(await f.actions.delegating(props(OWNER), { role: "background", node: "build", program: "pi" })).toMatchObject({ program: "pi" });
	expect(await f.actions.delegating(props(OWNER), { role: "background", node: "build", program: "pi" })).not.toHaveProperty("model");

	const delegation = await land(f, "slot-r", "sess-r", "research");
	expect(delegation).toMatchObject({ program: "claude-code", model: "opus", thinkingLevel: "high" });
	expect(f.moves).toEqual([{ id: "sess-r", to: nodeStationId(OWNER, "research") }]);
	expect(f.mail.at(-1)).toMatchObject({ id: "sess-r" });
	expect(f.mail.at(-1)!.body).toContain("Name the files the change touches.");
	expect((await f.record()).nodes[0]!.stays).toEqual([{ session: "sess-r", enteredAt: "2026-09-30T12:00:00.000Z" }]);
	expect(f.shape("b1")).toMatchObject({ color: "accent", link: { session: "sess-r" } });

	/* A second Worker in the same node is a chip under the box, linked to it; the box keeps the first. */
	await land(f, "slot-r2", "sess-r2", "research");
	const chip = f.shape(chipShapeId(await f.record(), (await f.record()).nodes[0]!, "sess-r2"));
	expect(chip).toMatchObject({ kind: "rect", color: "accent", link: { session: "sess-r2" }, x: 0, y: 72 + 8, w: 160 });
	expect(f.shape("b1")?.link).toEqual({ session: "sess-r" });
});

test("next moves a Worker along an arrow with what the arrow carries, closes its stay with the outcome, and turns the arrow green; leave brings it home and tells the orchestrator", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	await expect(f.actions.next.run(f.tend, { node: "build" } as never, props(OWNER))).rejects.toThrow("stand in no workflow node");
	await expect(f.actions.next.run(f.tend, { node: "build" } as never, props("sess-r"))).rejects.toThrow('carries "findings"');
	await expect(f.actions.next.run(f.tend, { node: "build", handoff: { name: "notes", text: "x" } } as never, props("sess-r"))).rejects.toThrow('not "notes"');

	await f.actions.next.run(f.tend, { node: "build", outcome: "three files named", handoff: { name: "findings", text: "focus.ts\nwheel.ts" } } as never, props("sess-r"));
	expect(f.moves.at(-1)).toEqual({ id: "sess-r", to: nodeStationId(OWNER, "build") });
	const record = await f.record();
	expect(record.nodes[0]!.stays).toEqual([{ session: "sess-r", enteredAt: "2026-09-30T12:00:00.000Z", leftAt: "2026-09-30T12:00:00.000Z", outcome: "three files named" }]);
	expect(record.nodes[1]!.stays.map((stay) => stay.session)).toEqual(["sess-r"]);
	expect(record.handoffs?.map((each) => [each.name, each.body, each.deliveredTo?.session])).toEqual([["findings", "focus.ts\nwheel.ts", "sess-r"]]);
	expect(f.mail.some((each) => each.id === "sess-r" && each.body.includes("focus.ts\nwheel.ts"))).toBe(true);
	expect(f.shape("a1")?.color).toBe("green");
	expect(f.shape("b1")).toMatchObject({ color: "green", link: { session: "sess-r" } });
	expect(f.shape("b2")).toMatchObject({ color: "accent", link: { session: "sess-r" } });

	/* A hop nobody drew is Workers' own arrow, taken. */
	await f.actions.next.run(f.tend, { node: "research" } as never, props("sess-r"));
	expect(f.shape(arrowShapeId(record, "build", "research"))).toMatchObject({ kind: "arrow", from: "b2", to: "b1", color: "green" });

	await f.actions.leave.run(f.tend, { outcome: "failed: the wheel still stutters" } as never, props("sess-r"));
	expect(f.moves.at(-1)).toEqual({ id: "sess-r", to: "workers" });
	expect(f.mail.at(-1)).toEqual({ id: OWNER, body: 'sess-r left "Research": failed: the wheel still stutters' });
	expect(f.shape("b1")?.color).toBe("brick");
});

test("a Worker standing in a node delegates on into the next one, on that node's program; the hop is marked", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-b", "sess-b", "build");
	const delegation = await land(f, "slot-v", "sess-v", "review", "sess-b");
	expect(delegation).toMatchObject({ from: "build", node: { id: "review" } });
	expect(f.moves.at(-1)).toEqual({ id: "sess-v", to: nodeStationId(OWNER, "review") });
	expect(f.shape("a2")?.color).toBe("green");
	expect(f.shape("b3")).toMatchObject({ color: "accent", link: { session: "sess-v" } });
});

test("re-defining refuses to drop a node someone stands in and releases one nobody does; archiving the orchestrator releases every node and forgets the record, and a Worker archived in a node closes its stay", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-v", "sess-v", "review");
	const withoutReview = { ...stages, nodes: stages.nodes.slice(0, 2) };
	await expect(f.actions.defineWorkflow.run(f.tend, withoutReview as never, props(OWNER))).rejects.toThrow('"review" has sess-v standing');
	const withoutBuild = { ...stages, nodes: [stages.nodes[0]!, stages.nodes[2]!], edges: [] };
	await f.actions.defineWorkflow.run(f.tend, withoutBuild as never, props(OWNER));
	expect(f.released).toEqual([nodeStationId(OWNER, "build")]);
	expect(f.shape("b2")?.color).toBe("ink");

	await f.actions.removed(f.tend, "sess-v");
	expect((await f.record()).nodes[1]!.stays[0]).toMatchObject({ session: "sess-v", outcome: "archived" });

	await f.actions.removed(f.tend, OWNER);
	expect(f.released.slice(1).sort()).toEqual([nodeStationId(OWNER, "research"), nodeStationId(OWNER, "review")].sort());
	expect(await f.records.read(OWNER)).toBeNull();
});
