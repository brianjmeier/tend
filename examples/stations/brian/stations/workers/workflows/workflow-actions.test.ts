import { afterEach, expect, test } from "bun:test";
import { REQUEST_ID_PATTERN } from "tend";
import { agentCaller } from "tend/testing";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ActionProps, BoardOp, StationProps, Tend } from "tend";
import { pi } from "tend/agents";

import { shippedZellijAuthoring } from "../lib/workflow-machine-authoring";

import { opt } from "../lib/decode";
import type { RosterEntry } from "../lib/roster-entry";
import { workflowActions } from "./workflow-actions";
import type { NodeSpawn, SpawnLaunch } from "./workflow-launch";
import { handoffStore } from "./workflow-handoff";
import { chipShapeId, edgeShapeId, frameShapeId, frameSideShapeId, queuedShapeId, rootShapeId, shapePrefix, stageShapeId, taskArrowShapeId, type BoardShape, type Box } from "./workflow-layout";
import { nodeStationId, workflowRecords, type WorkflowRecord } from "./workflow-record";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-workflow-")); temps.push(path); return path; };

const OWNER = "sess-owner";
const box = (id: string, text: string | undefined, x = 0, y = 0): BoardShape => ({ id, kind: "rect", x, y, w: 160, h: 72, ...(text === undefined ? {} : { text }) } as BoardShape);
const arrow = (id: string, from: string, to: string): BoardShape => ({ id, kind: "arrow", from, to } as BoardShape);

const fakeTend = (shapes: BoardShape[]) => {
	const hosted: { directory: string; owner: { session: string; stationId: string }; expectedStationId: string }[] = [];
	const released: string[] = [];
	const moves: { id: string; to: string }[] = [];
	const mail: { id: string; body: string; delivery: "queue" | "steer"; when: "now" | "running"; requestId: string; tags?: string[] }[] = [];
	const patches: BoardOp[] = [];
	const boards = new Map<string, BoardShape[]>([["plan", shapes]]);
	const on = (board: string): BoardShape[] => boards.get(board) ?? boards.set(board, []).get(board)!;
	const apply = (into: BoardShape[], op: BoardOp) => {
		const replaced = (id: string, change: (shape: BoardShape) => BoardShape) => into.splice(0, into.length, ...into.map((shape) => (shape.id === id ? change(shape) : shape)));
		patches.push(op);
		if (op.op === "add") into.splice(op.at ?? into.length, 0, op.shape);
		if (op.op === "replace") replaced(op.shape.id, () => op.shape);
		if (op.op === "remove") into.splice(0, into.length, ...into.filter((shape) => shape.id !== op.id));
		if (op.op === "set") replaced(op.id, (shape) => ({ ...shape, ...op.fields }) as BoardShape);
		if (op.op === "link") replaced(op.id, (shape) => ({ ...shape, link: "to" in op ? { to: op.to } : { session: op.session } }));
		if (op.op === "unlink") replaced(op.id, ({ link: _, ...rest }) => rest as BoardShape);
	};
	const tend = {
		board: {
			read: async (input: { board: string }) => ({ boards: { [input.board]: { revision: 1, shapes: [...on(input.board)] } } }),
			patch: async (input: { board: string; ops: BoardOp[] }) => { for (const op of input.ops) apply(on(input.board), op); return {}; },
		},
		sessions: {
			move: async (id: string, to: string) => { moves.push({ id, to }); },
			send: async (input: { id: string; body: string; delivery: "queue" | "steer"; when: "now" | "running"; requestId: string; tags?: string[] }) => { expect(input.requestId).toMatch(REQUEST_ID_PATTERN); mail.push(input); },
		},
		stations: {
			host: async (input: (typeof hosted)[number]) => { hosted.push(input); return { stationId: input.expectedStationId, fingerprint: "fp", revision: hosted.length }; },
			release: async (input: { stationId: string }) => { released.push(input.stationId); },
		},
	} as unknown as Tend<unknown, unknown>;
	return { tend, hosted, released, moves, mail, shapes, patches, boardShapes: on, shape: (id: string) => shapes.find((shape) => shape.id === id) };
};

const props = (sessionId: string | null): ActionProps => ({
	machine: "local", id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal, checked: null, agentChoice: { kind: "not-requested" },
	caller: sessionId === null ? { kind: "user" } : agentCaller(sessionId),
});

const worker = (slot: string, sessionId: string | undefined, over: Partial<RosterEntry> = {}): RosterEntry => ({
	slot, role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER, root: "slot-owner", goal: slot,
	...(sessionId === undefined ? {} : { sessionId }), workspace: { mode: "conversation" }, ...over,
});

const fixture = (shapes: BoardShape[] = []) => {
	const entries: RosterEntry[] = [];
	const records = workflowRecords({ root: join(temp(), "workflows") });
	const faked = fakeTend(shapes);
	let identities = 0;
	const newId = () => `handoff-${++identities}`;
	const launches: SpawnLaunch[] = [];
	const launching = { failsAfterAccepting: false, refuses: "" };
	const live: StationProps["sessions"] = [conversing(OWNER, "idle")];
	const checkouts = new Map<string, { branch: string | null; pushed: boolean }>();
	const launch = async (_tend: unknown, _ctx: StationProps, spawn: SpawnLaunch) => {
		if (launching.refuses !== "") throw new Error(launching.refuses);
		launches.push(spawn);
		const accepted = entries.find((entry) => entry.requestId === spawn.requestId);
		if (accepted !== undefined) return { slot: accepted.slot };
		const slot = `slot-spawned-${launches.length}`;
		entries.push(worker(slot, undefined, { origin: { kind: "session", sessionId: spawn.owner }, supervisor: spawn.owner, requestId: spawn.requestId, goal: spawn.goal, recipe: { workspace: { mode: "conversation" }, ...opt("program", spawn.selection.program), workflow: spawn.workflow } }));
		if (launching.failsAfterAccepting) throw new Error("The daemon stopped.");
		return { slot };
	};
	const branches = {
		branchOf: async (_tend: unknown, cwd: string) => checkouts.get(cwd)?.branch ?? null,
		isPushed: async (_tend: unknown, cwd: string) => checkouts.get(cwd)?.pushed ?? false,
	};
	const authoring = shippedZellijAuthoring({ host: "local", agent: pi(), agents: [], environmentDirectory: null, runner: null });
	const restart = () => workflowActions({ home: "workers", prs: "fixers", authoring, offeredPrograms: ["pi", "claude-code", "codex", "opencode"], records, roster: { entries: async () => entries }, now: () => "2026-09-30T12:00:00.000Z", newId, launch, checkouts: branches });
	const actions = restart();
	const record = async (): Promise<WorkflowRecord> => (await records.read(OWNER))!;
	const station = (): StationProps => ({ ...props(null), sessions: [...live] });
	return { ...faked, entries, records, actions, restart, record, launches, launching, live, checkouts, station };
};

const edge = (from: string, to: string, kind: string, carries = "nothing", path = "handoffs") => ({ from, to, kind, carries, path });

const node = (id: string, over: Record<string, unknown> = {}) => ({ id, title: id, prompt: "x", program: "default", model: "default", thinkingLevel: "default", produces: [], ...over });

const stages = {
	board: "plan",
	name: "wheel fix",
	nodes: [
		{ id: "research", title: "Research", prompt: "Name the files the change touches.", program: "claude-code", model: "opus", thinkingLevel: "high", produces: [{ name: "findings", kind: "text", description: "The files, one line each." }] },
		{ id: "build", title: "Build", prompt: "Build what research named.", program: "codex", model: "default", thinkingLevel: "default", produces: [] },
		{ id: "review", title: "Review", prompt: "Review the diff.", program: "default", model: "default", thinkingLevel: "default", produces: [] },
	],
	edges: [
		edge("research", "build", "move", "findings"),
		edge("build", "review", "move"),
		edge("orchestrator", "research", "spawn"),
		edge("orchestrator", "build", "spawn"),
		edge("orchestrator", "review", "spawn"),
	],
};

const ROOTED = stages.edges.slice(2);

const edgeShape = (f: ReturnType<typeof fixture>, from: string, to: string) => f.shape(edgeShapeId({ owner: OWNER }, { from, to }));
const stageShape = (f: ReturnType<typeof fixture>, node: string) => f.shape(stageShapeId({ owner: OWNER }, node));
const chipShape = (f: ReturnType<typeof fixture>, node: string, session: string) => f.shape(chipShapeId({ owner: OWNER }, node, session));
const drawnByWorkers = (f: ReturnType<typeof fixture>) => f.shapes.filter((shape) => shape.drawnBy === "workers");

const spawnOf = (f: ReturnType<typeof fixture>, from: string, input: Record<string, unknown>): Promise<NodeSpawn> =>
	f.actions.delegate(f.tend, props(from), input as never, async (spawn) => spawn);

const land = async (f: ReturnType<typeof fixture>, slot: string, session: string, node: string, from: string = OWNER, handoff?: { name: string; text: string }) => {
	const spawn = await f.actions.delegate(f.tend, props(from), { role: "background", node, ...(handoff === undefined ? {} : { handoff }) }, async (spawn) => {
		f.entries.push(worker(slot, session, { recipe: { workspace: { mode: "conversation" }, workflow: spawn.workflow }, ...(from === OWNER ? {} : { supervisor: from, origin: { kind: "session", sessionId: from } }) }));
		return spawn;
	});
	await f.actions.landed(f.tend, { slot, sessionId: session });
	return { spawn };
};

test("defineWorkflow takes structure only, hosts one station per node for its orchestrator, and draws the workflow on its board for it: frame, the orchestrator's card under the workflow's name, muted stages and every edge with its kind, all marked as drawn by Workers", async () => {
	const f = fixture();
	const define = (input: unknown) => f.actions.defineWorkflow.run(f.tend, input as never, props(OWNER));
	await expect(f.actions.defineWorkflow.run(f.tend, stages as never, props(null))).rejects.toThrow("Only an agent's session");
	await expect(define({ board: "plan", nodes: [] })).rejects.toThrow("1–12 nodes");
	await expect(define({ board: "plan", name: "w", nodes: [node("a", { program: "gemini" })], edges: [edge("orchestrator", "a", "spawn")] })).rejects.toThrow('names the program "gemini"');
	await expect(define({ board: "plan", name: "w", nodes: [node("a", { title: undefined })], edges: [] })).rejects.toThrow('Node "a" needs a title');
	await expect(define({ board: "plan", name: "w", nodes: [node("a", { model: undefined })], edges: [] })).rejects.toThrow('Node "a" needs model: an exact choice, or "default"');
	await expect(define({ board: "plan", name: "w", nodes: [node("a", { produces: [{ name: "nothing", kind: "text", description: "d" }] })], edges: [] })).rejects.toThrow('cannot name an artefact "nothing"');
	await expect(define({ board: "plan", name: "w", nodes: [node("orchestrator")], edges: [] })).rejects.toThrow("names you");
	await expect(define({ ...stages, name: undefined })).rejects.toThrow("1–60 characters");
	await expect(define({ ...stages, edges: [{ ...ROOTED[0], carries: "findings" }, ...ROOTED.slice(1), stages.edges[0], stages.edges[1]] })).rejects.toThrow('carries "nothing"');
	await expect(define({ ...stages, edges: [edge("build", "review", "move", "nothing", "src/"), ...ROOTED] })).rejects.toThrow('its path is "handoffs"');
	await expect(define({ ...stages, name: "n".repeat(61) })).rejects.toThrow("1–60 characters");
	await expect(define({ ...stages, edges: [...stages.edges, edge("research", "deploy", "move")] })).rejects.toThrow('reaches "deploy", which is not a node');
	await expect(define({ ...stages, edges: [edge("build", "review", "move", "diff"), ...ROOTED] })).rejects.toThrow('produces no "diff"');
	await expect(define({ ...stages, edges: [{ from: "research", to: "build", carries: "nothing", path: "handoffs" }, ...ROOTED] })).rejects.toThrow("needs a kind: move or spawn");
	await expect(define({ ...stages, edges: [edge("orchestrator", "research", "move")] })).rejects.toThrow("must spawn");
	await expect(define({ ...stages, edges: [ROOTED[0], edge("build", "review", "move")] })).rejects.toThrow('Node "build" would hang off nothing');
	expect(f.hosted).toEqual([]);
	expect(f.shapes).toEqual([]);

	const answer = await define(stages) as { nodes: { id: string; title: string; program?: string }[]; next: string };
	expect(answer.nodes).toEqual([{ id: "research", title: "Research", program: "claude-code" }, { id: "build", title: "Build", program: "codex" }, { id: "review", title: "Review" }]);
	expect(answer.next).toContain('"research", "build", "review"');
	expect(answer).not.toHaveProperty("redrew");
	expect(f.hosted.map((each) => [each.expectedStationId, each.owner])).toEqual(["research", "build", "review"].map((id) => [nodeStationId(OWNER, id), { session: OWNER, stationId: "workers" }]));
	const tree = readFileSync(join(f.hosted[0]!.directory, "tend.station.ts"), "utf8");
	expect(tree).toContain(`id: "${nodeStationId(OWNER, "research")}"`);
	expect(tree).toContain('["actions.workers.next","actions.workers.leave","actions.workers.delegate","actions.workers.database","actions.workers.releaseDatabase","actions.workers.addMonitor","actions.workers.wakeAt","actions.workers.watchSlack","actions.workers.listMonitors","actions.workers.setMonitor","actions.workers.removeMonitor","actions.fixers.find",');
	expect(tree).toContain('"actions.fixers.askLease"');
	expect(tree).toContain("machine: local({ terminal: zellij() })");

	const record = await f.record();
	expect(record.edges.map((edge) => [edge.from, edge.to, edge.kind, edge.handoff?.name])).toEqual([["research", "build", "move", "findings"], ["build", "review", "move", undefined], ["orchestrator", "research", "spawn", undefined], ["orchestrator", "build", "spawn", undefined], ["orchestrator", "review", "spawn", undefined]]);
	expect(f.shapes[0]!.id).toBe(frameSideShapeId(record, "top"));
	expect(["top", "right", "bottom", "left"].map((side) => f.shape(frameSideShapeId(record, side as "top"))?.kind)).toEqual(["line", "line", "line", "line"]);
	expect(f.shape(rootShapeId(record))).toMatchObject({ text: "wheel fix", link: { session: OWNER } });
	expect(["research", "build", "review"].map((id) => stageShape(f, id))).toMatchObject([{ text: "Research", color: "muted" }, { text: "Build", color: "muted" }, { text: "Review", color: "muted" }]);
	expect(["research", "build", "review"].map((id) => stageShape(f, id)?.link)).toEqual([undefined, undefined, undefined]);
	expect([edgeShape(f, "research", "build"), edgeShape(f, "orchestrator", "review")]).toMatchObject([{ kind: "arrow", text: "move", from: stageShapeId(record, "research"), to: stageShapeId(record, "build") }, { text: "spawn", from: rootShapeId(record) }]);
	expect(f.shapes.every((shape) => shape.drawnBy === "workers" && shape.group === shapePrefix(record))).toBe(true);
	expect(record.drawing.place).toEqual({ kind: "at", x: 0, y: 0 });
});

test("delegate { node } and enter start work only where an edge from the orchestrator leads; delegate starts on the node's program, model and effort unless named, lands in the node, is told its brief, and gets its own chip under the stage", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [stages.edges[0], stages.edges[1], ROOTED[0]] } as never, props(OWNER));
	await expect(spawnOf(f, OWNER, { role: "background", node: "build" })).rejects.toThrow('No edge leads from "orchestrator" to "build"');
	f.entries.push(worker("slot-x", "sess-x"));
	await expect(f.actions.enter.run(f.tend, { node: "review", session: "sess-x" } as never, props(OWNER))).rejects.toThrow('No edge leads from "orchestrator" to "review"');
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await expect(spawnOf(f, OWNER, { role: "frontline", node: "research" })).rejects.toThrow("background");
	await expect(spawnOf(f, OWNER, { role: "background", node: "deploy" })).rejects.toThrow('no node "deploy"');
	expect((await spawnOf(f, OWNER, { role: "background", node: "build", program: "pi" })).selection).toMatchObject({ program: "pi" });
	expect((await spawnOf(f, OWNER, { role: "background", node: "build", program: "pi" })).selection).not.toHaveProperty("model");

	const { spawn } = await land(f, "slot-r", "sess-r", "research");
	expect(spawn.selection).toMatchObject({ program: "claude-code", model: "opus", thinkingLevel: "high" });
	expect(f.moves).toEqual([{ id: "sess-r", to: nodeStationId(OWNER, "research") }]);
	expect(f.mail.at(-1)).toMatchObject({ id: "sess-r", tags: ["brief"] });
	expect(f.mail.at(-1)!.body).toContain("Name the files the change touches.");
	for (const named of ["actions.workers.next { node }", "actions.workers.leave { outcome }", "mcp__tend__actions_workers_next", "mcp__tend__actions_workers_leave", 'search your tools for "tend"']) expect(f.mail.at(-1)!.body).toContain(named);
	expect((await f.record()).nodes[0]!.stays).toEqual([{ session: "sess-r", enteredAt: "2026-09-30T12:00:00.000Z" }]);
	expect(stageShape(f, "research")).toMatchObject({ color: "accent" });
	expect(chipShape(f, "research", "sess-r")).toMatchObject({ color: "accent", link: { session: "sess-r" } });
	expect(edgeShape(f, "orchestrator", "research")?.color).toBe("green");

	await land(f, "slot-r2", "sess-r2", "research");
	const [first, second] = [chipShape(f, "research", "sess-r"), chipShape(f, "research", "sess-r2")] as unknown as { x: number; y: number; h: number }[];
	expect(second).toMatchObject({ x: first!.x, link: { session: "sess-r2" } });
	expect(second!.y).toBeGreaterThan(first!.y + first!.h);

	await f.actions.enter.run(f.tend, { node: "review", session: "sess-x" } as never, props(OWNER));
	expect(chipShape(f, "review", "sess-x")).toMatchObject({ link: { session: "sess-x" } });
});

const page = (id: string, x: number, y: number): BoardShape => ({ id, kind: "html", x, y, w: 900, h: 600, html: "<h1>A long document</h1>" } as BoardShape);
const frameOf = (f: ReturnType<typeof fixture>, record: WorkflowRecord): Box => {
	const top = f.shape(frameSideShapeId(record, "top")) as unknown as { from: { x: number; y: number }; to: { x: number } };
	const right = f.shape(frameSideShapeId(record, "right")) as unknown as { from: { y: number }; to: { y: number } };
	return { x: top.from.x, y: top.from.y, w: top.to.x - top.from.x, h: right.to.y - right.from.y };
};
const moved = (shape: BoardShape, dx: number, dy: number): BoardShape => {
	const by = (point: unknown) => (typeof point === "object" && point !== null ? { x: (point as { x: number }).x + dx, y: (point as { y: number }).y + dy } : point);
	const held = shape as unknown as Record<string, unknown>;
	if ("x" in held) return { ...held, x: (held.x as number) + dx, y: (held.y as number) + dy } as unknown as BoardShape;
	return { ...held, from: by(held.from), to: by(held.to), ...(held.points === undefined ? {} : { points: (held.points as unknown[]).map(by) }) } as unknown as BoardShape;
};
const sharesColumn = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w;
const overlaps = (a: Box, b: Box): boolean => sharesColumn(a, b) && a.y < b.y + b.h && b.y < a.y + a.h;

test("the drawing goes beside what is already on the board, top-aligned to its right, and never touches it; a shape of the workflow moved or removed by hand is drawn back and the next answer says so, while the agent's own shapes stay as they are", async () => {
	const note = box("note", "Queued: the next fix", 40, 160);
	const f = fixture([note]);
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	for (const index of [1, 2, 3, 4]) await land(f, `slot-r${index}`, `sess-r${index}`, "research");
	const record = await f.record();
	const frame = frameOf(f, record);
	expect(frame.x).toBeGreaterThan(40 + 160);
	expect(frame.y).toBe(160);
	expect(f.shape("note")).toEqual(note);

	const stage = stageShape(f, "build") as unknown as { x: number; y: number };
	f.shapes.splice(f.shapes.findIndex((shape) => shape.id === stageShapeId(record, "build")), 1, { ...stageShape(f, "build")!, x: stage.x + 500, text: "Build (hand)" } as BoardShape);
	f.shapes.splice(f.shapes.findIndex((shape) => shape.id === edgeShapeId(record, { from: "research", to: "build" })), 1);
	const answer = await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER)) as { redrew?: string };
	expect(answer.redrew).toContain("drew back 2 shapes");
	expect(stageShape(f, "build")).toMatchObject({ x: stage.x, text: "Build" });
	expect(edgeShape(f, "research", "build")).toBeDefined();
	expect(f.shape("note")).toEqual(note);
	const again = await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER)) as { redrew?: string };
	expect(again).not.toHaveProperty("redrew");
});

test("pages are drawn as tall as their content, so the drawing never goes below a page: it stands to the right of the pages, clear of every page's column", async () => {
	const pages = [page("journey", 0, 0), page("identity", 980, 0)];
	const f = fixture([...pages]);
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const frame = frameOf(f, await f.record());
	for (const each of pages) expect(sharesColumn(frame, each as unknown as Box)).toBe(false);
	expect(frame).toMatchObject({ y: 0 });
	expect(frame.x).toBeGreaterThan(980 + 900);
});

test("a drawing that grows into a shape drawn beside it since is placed afresh, clear of everything; one moved by hand onto the agent's shapes stays where it was put", async () => {
	const f = fixture();
	const two = { ...stages, nodes: stages.nodes.slice(0, 2), edges: [stages.edges[0], ROOTED[0], ROOTED[1]] };
	await f.actions.defineWorkflow.run(f.tend, two as never, props(OWNER));
	const record = await f.record();
	const before = frameOf(f, record);
	const later = page("citation", before.x + before.w + 40, before.y);
	f.shapes.push(later);
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const grown = frameOf(f, record);
	expect(grown.w).toBeGreaterThan(before.w);
	expect(sharesColumn(grown, later as unknown as Box)).toBe(false);
	expect(f.shape("citation")).toEqual(later);

	const note = box("note", "mine", grown.x, grown.y + grown.h + 400);
	f.shapes.push(note);
	f.shapes.splice(0, f.shapes.length, ...f.shapes.map((shape) => (shape.drawnBy === "workers" ? moved(shape, -20, grown.h + 380) : shape)));
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	expect(frameOf(f, record)).toMatchObject({ x: grown.x - 20, y: grown.y + grown.h + 380 });
	expect(overlaps(frameOf(f, record), note as unknown as Box)).toBe(true);
});

test("a page above the drawing that is drawn taller than it was framed, down into the drawing, sends the drawing to stand clear of it", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const record = await f.record();
	const frame = frameOf(f, record);
	const above = page("doc", frame.x, frame.y - 700);
	f.shapes.push(above);
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	expect(frameOf(f, record)).toMatchObject({ x: frame.x, y: frame.y });

	const tall = { ...above, h: 2400 } as BoardShape;
	f.shapes.splice(f.shapes.indexOf(above), 1, tall);
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	expect(overlaps(frameOf(f, record), tall as unknown as Box)).toBe(false);
	expect(f.shape("doc")).toEqual(tall);
});

test("a drawing the person drags onto a page stays where it was put on the redraw right after the drag; a later redraw sends it clear of the page", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const record = await f.record();
	const frame = frameOf(f, record);
	const doc = page("doc", frame.x, frame.y + frame.h + 400);
	f.shapes.push(doc);
	f.shapes.splice(0, f.shapes.length, ...f.shapes.map((shape) => (shape.drawnBy === "workers" ? moved(shape, 10, frame.h + 420) : shape)));
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	expect(frameOf(f, record)).toMatchObject({ x: frame.x + 10, y: frame.y + frame.h + 420 });
	expect(overlaps(frameOf(f, record), doc as unknown as Box)).toBe(true);

	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	expect(overlaps(frameOf(f, record), doc as unknown as Box)).toBe(false);
});

test("a drawing dragged into open space keeps that place until it grows into something it did not meet there: then it is placed afresh, clear of everything", async () => {
	const f = fixture();
	const two = { ...stages, nodes: stages.nodes.slice(0, 2), edges: [stages.edges[0], ROOTED[0], ROOTED[1]] };
	await f.actions.defineWorkflow.run(f.tend, two as never, props(OWNER));
	const record = await f.record();
	f.shapes.splice(0, f.shapes.length, ...f.shapes.map((shape) => (shape.drawnBy === "workers" ? moved(shape, 0, 3000) : shape)));
	await f.actions.defineWorkflow.run(f.tend, two as never, props(OWNER));
	const dragged = frameOf(f, record);
	const later = box("later", "beside it", dragged.x + dragged.w + 40, dragged.y);
	f.shapes.push(later);
	await f.actions.defineWorkflow.run(f.tend, two as never, props(OWNER));
	expect(frameOf(f, record)).toMatchObject({ x: dragged.x, y: dragged.y });

	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const grown = frameOf(f, record);
	expect(grown.w).toBeGreaterThan(dragged.w);
	expect(overlaps(grown, later as unknown as Box)).toBe(false);
});

test("moving the workflow's frame moves the whole drawing there, and an unchanged draw writes nothing", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const record = await f.record();
	const before = stageShape(f, "build") as unknown as { x: number; y: number };
	const patched = f.patches.length;
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	expect(f.patches.length).toBe(patched);

	const top = f.shape(frameSideShapeId(record, "top"))!;
	f.shapes.splice(f.shapes.indexOf(top), 1, { ...top, from: { x: 300, y: 200 } } as BoardShape);
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	expect(f.shape(frameSideShapeId(record, "top"))).toMatchObject({ from: { x: 300, y: 200 } });
	expect(stageShape(f, "build")).toMatchObject({ x: before.x + 300, y: before.y + 200 });
	expect((await f.record()).drawing.place).toEqual({ kind: "at", x: 300, y: 200 });
});

test("a drawing the board refuses is said in the answer, and the structure stands", async () => {
	const f = fixture();
	(f.tend.board as unknown as { patch: () => Promise<never> }).patch = async () => { throw new Error("A board holds 2000 shapes."); };
	const answer = await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER)) as { notDrawn?: string };
	expect(answer.notDrawn).toContain("A board holds 2000 shapes.");
	expect((await f.record()).nodes.map((each) => each.id)).toEqual(["research", "build", "review"]);
	const planned = await f.actions.planTasks.run(f.tend, { tasks: [{ id: "a", node: "build", goal: "g", after: [] }] } as never, props(OWNER)) as { notDrawn?: string };
	expect(planned.notDrawn).toContain("A board holds 2000 shapes.");
});

test("dragging the whole drawing by any distance, fractions included, moves it there without drawing anything back", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-r1", "sess-r1", "research");
	await f.actions.planTasks.run(f.tend, { tasks: [{ id: "a", node: "research", goal: "g", after: [] }, { id: "b", node: "build", goal: "g", after: [{ task: "a", kind: "spawn" }] }, { id: "c", node: "review", goal: "g", after: [{ task: "a", kind: "spawn" }, { task: "b", kind: "spawn" }] }] } as never, props(OWNER));
	f.shapes.splice(0, f.shapes.length, ...f.shapes.map((shape) => moved(shape, 13.37, 7.1)));
	const patched = f.patches.length;
	const answer = await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	expect(answer).not.toHaveProperty("redrew");
	expect(f.patches.length).toBe(patched);
});

test("a re-define that would strand a node is refused, even one that only drops the node's last edge from the orchestrator", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await expect(f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [stages.edges[0], ROOTED[0], ROOTED[1]] } as never, props(OWNER))).rejects.toThrow('Node "review" would hang off nothing');
	await f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [edge("build", "research", "spawn"), stages.edges[1], ROOTED[1]] } as never, props(OWNER));
	await expect(f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [edge("build", "research", "spawn"), stages.edges[1]] } as never, props(OWNER))).rejects.toThrow("would hang off nothing");
	expect((await f.record()).edges.map((edge) => `${edge.from}→${edge.to}`)).toEqual(["build→research", "build→review", "orchestrator→build"]);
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
	const handoffs = handoffStore(f.records.handoffs(OWNER));
	expect(readdirSync(f.records.handoffs(OWNER)).map((id) => handoffs.read(id)).map((each) => [each?.name, each?.body, each?.producedBy, each?.deliveredTo?.session])).toEqual([["findings", "focus.ts\nwheel.ts", "sess-r", "sess-r"]]);
	expect(f.mail.some((each) => each.id === "sess-r" && each.body.includes("focus.ts\nwheel.ts") && each.tags?.[0] === "handoff")).toBe(true);
	expect(edgeShape(f, "research", "build")?.color).toBe("green");
	expect(stageShape(f, "research")).toMatchObject({ color: "green" });
	expect(chipShape(f, "research", "sess-r")).toMatchObject({ link: { session: "sess-r" } });
	expect(stageShape(f, "build")).toMatchObject({ color: "accent" });
	expect(chipShape(f, "build", "sess-r")).toMatchObject({ link: { session: "sess-r" } });

	await expect(f.actions.next.run(f.tend, { node: "research" } as never, props("sess-r"))).rejects.toThrow('No edge leads from "build" to "research"');
	expect((await f.record()).edges).toHaveLength(5);

	await f.actions.leave.run(f.tend, { outcome: "failed: the wheel still stutters" } as never, props("sess-r"));
	expect(f.moves.at(-1)).toEqual({ id: "sess-r", to: "workers" });
	expect(f.mail.at(-1)).toEqual({ id: OWNER, body: 'sess-r left "Build": failed: the wheel still stutters', delivery: "steer", when: "now", tags: ["left"], requestId: expect.stringMatching(/^left-sess-r-/) });
	expect(stageShape(f, "build")?.color).toBe("brick");
});

test("a Worker standing in a node delegates on into the next one along a spawn arrow, on that node's program; the hop is marked", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [stages.edges[0]!, { ...stages.edges[1]!, kind: "spawn" }, ...ROOTED] } as never, props(OWNER));
	await land(f, "slot-b", "sess-b", "build");
	const { spawn } = await land(f, "slot-v", "sess-v", "review", "sess-b");
	expect(spawn.workflow).toMatchObject({ from: "build", node: "review" });
	expect(f.moves.at(-1)).toEqual({ id: "sess-v", to: nodeStationId(OWNER, "review") });
	expect(edgeShape(f, "build", "review")?.color).toBe("green");
	expect(stageShape(f, "review")).toMatchObject({ color: "accent" });
	expect(chipShape(f, "review", "sess-v")).toMatchObject({ link: { session: "sess-v" } });
});

test("re-defining refuses to drop a node someone stands in and releases one nobody does; archiving the orchestrator releases every node and forgets the record, and a Worker archived in a node closes its stay", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-v", "sess-v", "review");
	const withoutReview = { ...stages, nodes: stages.nodes.slice(0, 2), edges: [stages.edges[0], ROOTED[0], ROOTED[1]] };
	await expect(f.actions.defineWorkflow.run(f.tend, withoutReview as never, props(OWNER))).rejects.toThrow('"review" has sess-v standing');
	const withoutBuild = { ...stages, nodes: [stages.nodes[0]!, stages.nodes[2]!], edges: [ROOTED[0], ROOTED[2]] };
	await f.actions.defineWorkflow.run(f.tend, withoutBuild as never, props(OWNER));
	expect(f.released).toEqual([nodeStationId(OWNER, "build")]);
	expect(stageShape(f, "build")).toBeUndefined();
	expect(drawnByWorkers(f).filter((shape) => shape.id.includes("-build"))).toEqual([]);

	await f.actions.removed(f.tend, "sess-v");
	expect((await f.record()).nodes[1]!.stays[0]).toMatchObject({ session: "sess-v", outcome: "archived" });

	await f.actions.removed(f.tend, OWNER);
	expect(f.released.slice(1).sort()).toEqual([nodeStationId(OWNER, "research"), nodeStationId(OWNER, "review")].sort());
	expect(await f.records.read(OWNER)).toBeNull();
});

test("a delegate { node } accepted before a reload still lands in its node: the node rides the launch, and the reloaded Workers' loop takes it in with its handoff, once; a refused launch leaves no handoff behind", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	const { workflow } = await spawnOf(f, "sess-r", { role: "background", node: "build", handoff: { name: "findings", text: "focus.ts" } });
	expect(workflow).toEqual({ owner: OWNER, node: "build", from: "research", handoff: "hd-handoff-1" });
	const launch = worker("slot-b", undefined, { supervisor: "sess-r", origin: { kind: "session", sessionId: "sess-r" }, recipe: { workspace: { mode: "conversation" }, workflow } });
	f.entries.push(launch);
	const moved = f.moves.length;

	const reloaded = f.restart();
	f.entries.splice(f.entries.indexOf(launch), 1, { ...launch, sessionId: "sess-b" });
	await reloaded.settle(f.tend, f.station());
	expect(f.moves.slice(moved)).toEqual([{ id: "sess-b", to: nodeStationId(OWNER, "build") }]);
	expect(f.mail.some((each) => each.id === "sess-b" && each.body.includes("focus.ts"))).toBe(true);
	expect(edgeShape(f, "research", "build")?.color).toBe("green");
	await Promise.all([reloaded.landed(f.tend, { slot: "slot-b", sessionId: "sess-b" }), reloaded.settle(f.tend, f.station())]);
	await reloaded.leave.run(f.tend, { outcome: "wired" } as never, props("sess-b"));
	await reloaded.settle(f.tend, f.station());
	expect(f.moves.slice(moved)).toEqual([{ id: "sess-b", to: nodeStationId(OWNER, "build") }, { id: "sess-b", to: "workers" }]);

	const offered: NodeSpawn[] = [];
	await expect(reloaded.delegate(f.tend, props("sess-r"), { role: "background", node: "build", handoff: { name: "findings", text: "never" } }, async (spawn) => { offered.push(spawn); throw new Error("The launch was refused."); })).rejects.toThrow("refused");
	const store = handoffStore(f.records.handoffs(OWNER));
	expect(offered[0]!.workflow.handoff).toBeDefined();
	expect(store.read(offered[0]!.workflow.handoff!)).toBeNull();
});

test("a Worker that left its node is not taken back in by a reload's sweep", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	await f.actions.leave.run(f.tend, { outcome: "research finished" } as never, props("sess-r"));
	const afterLeave = f.moves.length;
	await f.restart().settle(f.tend, f.station());
	expect(f.moves).toHaveLength(afterLeave);
	expect((await f.record()).nodes[0]?.stays).toEqual([{ session: "sess-r", enteredAt: "2026-09-30T12:00:00.000Z", leftAt: "2026-09-30T12:00:00.000Z", outcome: "research finished" }]);
});

test("an archived Worker with an accepted node launch cannot land on a later sweep", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const spawn = await spawnOf(f, OWNER, { role: "background", node: "research" });
	f.entries.push(worker("slot-r", "sess-r", { archived: true, recipe: { workspace: { mode: "conversation" }, workflow: spawn.workflow } }));
	await f.restart().settle(f.tend, f.station());
	expect(f.moves).toEqual([]);
	expect((await f.record()).nodes[0]?.stays).toEqual([]);
});

test("an orchestrator removed by any path — an app-side archive, a delete, an orphan retirement — brings its sub-Workers home before its nodes go", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-v", "sess-v", "review");
	await f.actions.removed(f.tend, OWNER);
	expect(f.moves.at(-1)).toEqual({ id: "sess-v", to: "workers" });
	expect(f.released.sort()).toEqual(["research", "build", "review"].map((node) => nodeStationId(OWNER, node)).sort());
	expect(await f.records.read(OWNER)).toBeNull();
});

const ownerGone = (f: ReturnType<typeof fixture>) => f.live.splice(0, f.live.length, ...f.live.filter((each) => each.id !== OWNER));

test("a workflow whose orchestrator was archived without its removal running ends on the next pass: its Workers come home, its node stations go and its record is forgotten", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-v", "sess-v", "review");
	f.entries.push(worker("slot-owner", OWNER, { role: "frontline", archived: true }));
	ownerGone(f);
	await settle(f);
	expect(f.moves.at(-1)).toEqual({ id: "sess-v", to: "workers" });
	expect(f.released.sort()).toEqual(["research", "build", "review"].map((node) => nodeStationId(OWNER, node)).sort());
	expect(await f.records.read(OWNER)).toBeNull();
});

test("a workflow whose orchestrator is on the board nowhere ends on the next pass; one whose orchestrator stands stays", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await settle(f);
	expect(f.released).toEqual([]);
	expect(await f.records.read(OWNER)).not.toBeNull();
	ownerGone(f);
	await settle(f);
	expect(f.released.sort()).toEqual(["research", "build", "review"].map((node) => nodeStationId(OWNER, node)).sort());
	expect(await f.records.read(OWNER)).toBeNull();
});

test("a pass ends an orchestrator's workflow exactly as its removal does", async () => {
	const ending = async (end: (f: ReturnType<typeof fixture>) => Promise<unknown>) => {
		const f = fixture();
		await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
		await land(f, "slot-v", "sess-v", "review");
		await end(f);
		return { moves: f.moves, released: f.released, mail: f.mail, record: await f.records.read(OWNER) };
	};
	const byPass = await ending(async (f) => { ownerGone(f); await settle(f); });
	const byRemoval = await ending((f) => f.actions.removed(f.tend, OWNER));
	expect(byPass).toEqual(byRemoval);
});

test("endWorkflow refuses without confirmed, and with it ends a live workflow named by its orchestrator or one of its stations", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-v", "sess-v", "review");
	await expect(f.actions.endWorkflow.run(f.tend, { workflow: OWNER, confirmed: false } as never, props(null))).rejects.toThrow("Confirm");
	expect(await f.records.read(OWNER)).not.toBeNull();
	await expect(f.actions.endWorkflow.run(f.tend, { workflow: "wf-00000000-review", confirmed: true } as never, props(null))).rejects.toThrow("No workflow");
	expect(await f.actions.endWorkflow.run(f.tend, { workflow: nodeStationId(OWNER, "review"), confirmed: true } as never, props(null))).toEqual({ workflow: "wheel fix", owner: OWNER, released: ["research", "build", "review"].map((node) => nodeStationId(OWNER, node)) });
	expect(f.moves.at(-1)).toEqual({ id: "sess-v", to: "workers" });
	expect(await f.records.read(OWNER)).toBeNull();
	const again = fixture();
	await again.actions.defineWorkflow.run(again.tend, stages as never, props(OWNER));
	await again.actions.endWorkflow.run(again.tend, { workflow: OWNER, confirmed: true } as never, props(null));
	expect(await again.records.read(OWNER)).toBeNull();
});

test("a next whose move is refused stores no handoff that nobody received", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	Object.assign((f.tend as unknown as { sessions: object }).sessions, { move: async () => { throw new Error("The station refused the move."); } });
	await expect(f.actions.next.run(f.tend, { node: "build", handoff: { name: "findings", text: "focus.ts" } } as never, props("sess-r"))).rejects.toThrow("refused the move");
	const stored = (() => { try { return readdirSync(f.records.handoffs(OWNER)); } catch { return []; } })();
	expect(stored).toEqual([]);
});

test("a version-1 workflow record and its tree are let go: by the sweep that reads every record, and by its owner leaving", async () => {
	const { mkdirSync, writeFileSync, existsSync } = await import("node:fs");
	const f = fixture();
	mkdirSync(f.records.root, { recursive: true });
	const old = join(f.records.root, "sess-old.json");
	writeFileSync(old, JSON.stringify({ version: 1, workflow: { owner: "sess-old" } }));
	mkdirSync(join(f.records.root, "sess-old", "nodes"), { recursive: true });
	expect(await f.records.all()).toEqual([]);
	expect(existsSync(old)).toBe(false);
	expect(existsSync(join(f.records.root, "sess-old"))).toBe(false);

	writeFileSync(join(f.records.root, `${OWNER}.json`), JSON.stringify({ version: 1, workflow: { owner: OWNER } }));
	await f.actions.removed(f.tend, OWNER);
	expect(existsSync(join(f.records.root, `${OWNER}.json`))).toBe(false);
});

const spawning = { ...stages, edges: [{ ...stages.edges[0]!, kind: "spawn" }, ...stages.edges.slice(1)] };

test("next on a spawn arrow starts a background sub-Worker of the orchestrator in the target node, on its program, carrying the handoff; the caller stays in its node, open and green, and is told to end its turn", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	expect(edgeShape(f, "research", "build")).toMatchObject({ text: "spawn" });
	await land(f, "slot-r", "sess-r", "research");
	const moved = f.moves.length;

	const answer = await f.actions.next.run(f.tend, { node: "build", outcome: "three files named", handoff: { name: "findings", text: "focus.ts" } } as never, props("sess-r"));
	expect(answer).toMatchObject({ spawned: "slot-spawned-1", node: "build" });
	expect((answer as { next: string }).next).toContain("end your turn");
	expect(f.moves.length).toBe(moved);
	expect(f.launches).toHaveLength(1);
	expect(f.launches[0]).toMatchObject({ owner: OWNER, selection: { program: "codex" }, workflow: { owner: OWNER, node: "build", from: "research" } });
	const spawned = f.entries.find((entry) => entry.slot === "slot-spawned-1")!;
	expect(spawned).toMatchObject({ role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER });

	const research = (await f.record()).nodes[0]!;
	expect(research.stays).toEqual([{ session: "sess-r", enteredAt: "2026-09-30T12:00:00.000Z", spawned: "slot-spawned-1", outcome: "three files named" }]);
	expect(stageShape(f, "research")).toMatchObject({ color: "green" });
	expect(chipShape(f, "research", "sess-r")).toMatchObject({ link: { session: "sess-r" } });

	f.entries.splice(f.entries.indexOf(spawned), 1, { ...spawned, sessionId: "sess-b" });
	await f.actions.landed(f.tend, { slot: "slot-spawned-1", sessionId: "sess-b" });
	expect(f.moves.slice(moved)).toEqual([{ id: "sess-b", to: nodeStationId(OWNER, "build") }]);
	expect(f.mail.some((each) => each.id === "sess-b" && each.body.includes("focus.ts") && each.tags?.[0] === "handoff")).toBe(true);
	expect(edgeShape(f, "research", "build")).toMatchObject({ color: "green", text: "spawn" });
	expect(stageShape(f, "build")).toMatchObject({ color: "accent" });
	expect(chipShape(f, "build", "sess-b")).toMatchObject({ link: { session: "sess-b" } });

	const withoutResearch = { ...spawning, nodes: stages.nodes.slice(1), edges: [stages.edges[1], ROOTED[1]] };
	await expect(f.actions.defineWorkflow.run(f.tend, withoutResearch as never, props(OWNER))).rejects.toThrow('"research" has sess-r standing');
	await f.actions.removed(f.tend, OWNER);
	expect(f.moves.filter((each) => each.to === "workers").map((each) => each.id).sort()).toEqual(["sess-b", "sess-r"]);
});

test("a spawn retried after the launch was accepted but before the caller's stay was marked launches once", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	f.launching.failsAfterAccepting = true;
	const asked = { node: "build", handoff: { name: "findings", text: "focus.ts" } };
	await expect(f.actions.next.run(f.tend, asked as never, props("sess-r"))).rejects.toThrow("The daemon stopped");
	f.launching.failsAfterAccepting = false;

	expect(await f.actions.next.run(f.tend, asked as never, props("sess-r"))).toMatchObject({ spawned: "slot-spawned-1" });
	expect(await f.actions.next.run(f.tend, asked as never, props("sess-r"))).toMatchObject({ spawned: "slot-spawned-1" });
	expect(f.launches).toHaveLength(1);
	expect(f.entries.filter((entry) => entry.requestId !== undefined)).toHaveLength(1);
	expect((await f.record()).nodes[0]!.stays[0]!.spawned).toBe("slot-spawned-1");
});

const onBranch = (f: ReturnType<typeof fixture>, slot: string, cwd: string, branch: string, pushed: boolean) => {
	const index = f.entries.findIndex((entry) => entry.slot === slot);
	f.entries[index] = { ...f.entries[index]!, workspace: { mode: "isolated", cwd, repository: "R", branch: "main" } };
	f.checkouts.set(cwd, { branch, pushed });
};

test("next on a spawn arrow from an isolated checkout starts the new Worker on the caller's pushed branch, its goal the node's brief and the handoff; an unpushed branch launches nothing", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	onBranch(f, "slot-r", "/clones/r", "feat/x", false);
	const asked = { node: "build", outcome: "three files named", handoff: { name: "findings", text: "focus.ts" } };
	await expect(f.actions.next.run(f.tend, asked as never, props("sess-r"))).rejects.toThrow("push your branch first");
	expect(f.launches).toEqual([]);
	expect(handoffsOf(f)).toEqual([]);

	f.checkouts.set("/clones/r", { branch: "feat/x", pushed: true });
	await f.actions.next.run(f.tend, asked as never, props("sess-r"));
	expect(f.launches).toHaveLength(1);
	expect(f.launches[0]!.workspace).toEqual({ mode: "isolated", repository: "R", branch: "feat/x" });
	expect(f.launches[0]!.goal).toContain("Build what research named.");
	expect(f.launches[0]!.goal).toContain("focus.ts");
});

test("next on a spawn arrow whose handoff file is missing throws naming it and launches nothing", async () => {
	const f = fixture();
	const research = { ...stages.nodes[0]!, produces: [{ name: "notes", kind: "files", description: "The notes." }] };
	await f.actions.defineWorkflow.run(f.tend, { ...stages, nodes: [research, ...stages.nodes.slice(1)], edges: [edge("research", "build", "spawn", "notes", "docs"), ...ROOTED] } as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	await expect(f.actions.next.run(f.tend, { node: "build", handoff: { name: "notes", paths: ["/nowhere/notes.md"] } } as never, props("sess-r"))).rejects.toThrow("/nowhere/notes.md");
	expect(f.launches).toEqual([]);
	expect(handoffsOf(f)).toEqual([]);
});

test("a spawned Worker whose handoff is refused on landing marks the caller's child failed and mails the orchestrator and the caller spawn-failed with the reason", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	await f.actions.next.run(f.tend, { node: "build", outcome: "three files named", handoff: { name: "findings", text: "focus.ts" } } as never, props("sess-r"));
	const sessions = (f.tend as unknown as { sessions: { send: (input: { tags?: string[] }) => Promise<void> } }).sessions;
	const send = sessions.send;
	sessions.send = async (input) => { if (input.tags?.[0] === "handoff") throw new Error("The mailbox is full."); await send(input); };
	const index = f.entries.findIndex((entry) => entry.slot === "slot-spawned-1");
	f.entries[index] = { ...f.entries[index]!, sessionId: "sess-b" };
	await f.actions.landed(f.tend, { slot: "slot-spawned-1", sessionId: "sess-b" });
	expect(told(f)).toHaveLength(1);
	expect(told(f)[0]!.body).toContain("The mailbox is full.");
	expect(f.mail.filter((each) => each.id === "sess-r" && each.tags?.[0] === "spawn-failed")).toHaveLength(1);
	expect((await f.record()).nodes[0]!.stays[0]!.spawnFailed).toContain("The mailbox is full.");
});

test("writes to one workflow record are serialized: two Workers leaving at once both close their stays", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	await land(f, "slot-v", "sess-v", "review");
	await Promise.all([f.actions.leave.run(f.tend, { outcome: "named" } as never, props("sess-r")), f.actions.leave.run(f.tend, { outcome: "reviewed" } as never, props("sess-v"))]);
	const record = await f.record();
	expect([record.nodes[0]!.stays[0]!.outcome, record.nodes[2]!.stays[0]!.outcome]).toEqual(["named", "reviewed"]);
});

test("a version-2 record reads with every arrow a move, and a record from a newer Tend is left alone", async () => {
	const { mkdirSync, writeFileSync, existsSync } = await import("node:fs");
	const f = fixture();
	mkdirSync(f.records.root, { recursive: true });
	const v2Edge = { from: "research", to: "build", shape: "a1", drawn: "board", taken: [] };
	writeFileSync(join(f.records.root, `${OWNER}.json`), JSON.stringify({ version: 2, workflow: { owner: OWNER, board: "plan", nodes: [], edges: [v2Edge] } }));
	expect((await f.record()).edges).toEqual([{ from: "research", to: "build", kind: "move", taken: [] }]);
	expect((await f.record()).tasks).toEqual([]);

	const newer = join(f.records.root, "sess-newer.json");
	writeFileSync(newer, JSON.stringify({ version: 6, workflow: { owner: "sess-newer", tasks: [] } }));
	expect((await f.records.all()).map((record) => record.owner)).toEqual([OWNER]);
	expect(existsSync(newer)).toBe(true);
	await expect(f.records.read("sess-newer")).rejects.toThrow("newer Tend");
});

test("delegate { node } from inside a node follows its arrows: no arrow is refused, a move arrow is refused toward next, a spawn arrow is allowed", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	await land(f, "slot-b", "sess-b", "build");
	await expect(spawnOf(f, "sess-b", { role: "background", node: "research" })).rejects.toThrow('No edge leads from "build" to "research"');
	await expect(spawnOf(f, "sess-b", { role: "background", node: "review" })).rejects.toThrow('The edge build → review moves you: call next { node: "review" }');
	await land(f, "slot-r", "sess-r", "research");
	expect((await spawnOf(f, "sess-r", { role: "background", node: "build", handoff: { name: "findings", text: "focus.ts" } })).workflow).toMatchObject({ from: "research", node: "build" });
	expect((await spawnOf(f, OWNER, { role: "background", node: "review" })).workflow).toMatchObject({ node: "review" });
});

const task = (id: string, node: string) => ({ id, node, goal: `Do ${id}.` });

const PARSE = task("parse", "research");
const WIRE = task("wire", "build");
const SHIP = task("ship", "review");

const taskShape = (f: ReturnType<typeof fixture>, id: string) => drawnByWorkers(f).find((shape) => shape.kind === "rect" && (shape.text === id || shape.text?.startsWith(`${id} +`) === true));

const plan = async (f: ReturnType<typeof fixture>, tasks: readonly ReturnType<typeof task>[], arrows: readonly { from: string; to: string; kind: string }[]) => {
	if ((await f.records.read(OWNER)) === null) await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const planned = tasks.map((each) => ({ ...each, after: arrows.filter((arrow) => arrow.to === each.id).map((arrow) => ({ task: arrow.from, kind: arrow.kind })) }));
	return f.actions.planTasks.run(f.tend, { tasks: planned } as never, props(OWNER));
};

const statusOf = async (f: ReturnType<typeof fixture>, id: string) => (await f.record()).tasks.find((each) => each.id === id)!.status;

const conversing = (id: string, status: "idle" | "running") =>
	({ id, callsign: id, machine: "local", displayName: id, alive: true, conversation: { program: "pi", status, revision: 1, epoch: 0, pendingRequests: 0 } }) as StationProps["sessions"][number];

const landTask = async (f: ReturnType<typeof fixture>, id: string, session: string, cwd: string | null = null) => {
	const status = await statusOf(f, id);
	if (status.state !== "started") throw new Error(`Task ${id} is ${status.state}.`);
	const index = f.entries.findIndex((entry) => entry.slot === status.worker.slot);
	f.entries[index] = { ...f.entries[index]!, sessionId: session, ...(cwd === null ? {} : { workspace: { mode: "isolated", cwd, repository: "tend", branch: "main" } }) };
	f.live.push(conversing(session, "running"));
	await f.actions.landed(f.tend, { slot: status.worker.slot, sessionId: session });
};

const rests = (f: ReturnType<typeof fixture>, session: string) => {
	const index = f.live.findIndex((each) => each.id === session);
	f.live[index] = conversing(session, "idle");
};

const leaves = (f: ReturnType<typeof fixture>, session: string, outcome: string) => f.actions.leave.run(f.tend, { outcome } as never, props(session));

const settle = (f: ReturnType<typeof fixture>, actions = f.actions) => actions.settle(f.tend, f.station());

const heldMail = (f: ReturnType<typeof fixture>) => f.mail.filter((each) => each.id === OWNER && each.tags?.[0] === "held");

test("planTasks takes tasks and what each waits on: a task that waits on nothing starts at once where an edge from the orchestrator leads, one that waits shows as a muted chip, and the task becomes the label on its Worker's chip", async () => {
	const f = fixture();
	await expect(f.actions.planTasks.run(f.tend, { tasks: [{ ...PARSE, after: [] }] } as never, props(OWNER))).rejects.toThrow("no workflow yet");
	await f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [stages.edges[0], stages.edges[1], ROOTED[0]] } as never, props(OWNER));
	await expect(plan(f, [{ ...PARSE, node: "deploy" }], [])).rejects.toThrow('"deploy", which your workflow does not define');
	await expect(plan(f, [PARSE, WIRE], [])).rejects.toThrow('Task "wire" waits on nothing, so you start it in "build", but no edge leads from "orchestrator" to "build"');
	await expect(plan(f, [PARSE, WIRE], [{ from: "ship", to: "wire", kind: "spawn" }])).rejects.toThrow('"ship" is no task of yours');
	await expect(plan(f, [PARSE, WIRE, SHIP], [{ from: "parse", to: "wire", kind: "spawn" }, { from: "wire", to: "ship", kind: "spawn" }, { from: "ship", to: "wire", kind: "spawn" }])).rejects.toThrow("in a circle");
	await expect(plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "jump" }])).rejects.toThrow("needs a kind");
	expect(f.launches).toEqual([]);

	const answer = await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	expect(answer).toMatchObject({ tasks: [{ id: "parse", state: "started" }, { id: "wire", state: "queued" }] });
	expect(f.launches).toHaveLength(1);
	expect(f.launches[0]).toMatchObject({ owner: OWNER, workspace: { mode: "default" }, selection: { program: "claude-code", model: "opus", thinkingLevel: "high" }, workflow: { owner: OWNER, node: "research" } });
	expect(f.launches[0]!.requestId).toStartWith("task:");
	expect(f.launches[0]!.goal).toContain("Do parse.");
	expect([taskShape(f, "parse")?.color, taskShape(f, "wire")?.color]).toEqual(["accent", "muted"]);
	expect([taskShape(f, "parse")?.id, taskShape(f, "wire")?.id]).toEqual([queuedShapeId({ owner: OWNER }, "parse"), queuedShapeId({ owner: OWNER }, "wire")]);
	expect(f.shape(taskArrowShapeId({ owner: OWNER }, { from: "parse", to: "wire" }))).toMatchObject({ text: "spawn", from: queuedShapeId({ owner: OWNER }, "parse"), to: queuedShapeId({ owner: OWNER }, "wire") });

	await landTask(f, "parse", "sess-p");
	expect(f.moves.at(-1)).toEqual({ id: "sess-p", to: nodeStationId(OWNER, "research") });
	expect(taskShape(f, "parse")).toMatchObject({ id: chipShapeId({ owner: OWNER }, "research", "sess-p"), link: { session: "sess-p" } });
	expect(f.shape(queuedShapeId({ owner: OWNER }, "parse"))).toBeUndefined();
	expect(drawnByWorkers(f).filter((shape) => shape.link?.session === "sess-p")).toHaveLength(1);

	await plan(f, [{ ...WIRE, goal: "Wire it twice." }], [{ from: "parse", to: "wire", kind: "spawn" }]);
	expect((await f.record()).tasks.map((each) => [each.id, each.goal, each.status.state])).toEqual([["parse", "Do parse.", "started"], ["wire", "Wire it twice.", "queued"]]);
	expect(f.launches).toHaveLength(1);
	await expect(plan(f, [{ ...WIRE, id: "parse" }], [])).rejects.toThrow('"parse" is named twice, or has started');
});

test("a spawn arrow releases onto the upstream Worker's pushed branch with its outcome, holds when that branch is not pushed, and holds with the reason when the model is refused at release", async () => {
	const unpushed = fixture();
	await plan(unpushed, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await landTask(unpushed, "parse", "sess-p", "/clones/p");
	unpushed.checkouts.set("/clones/p", { branch: "fix-parser", pushed: false });
	await settle(unpushed);
	expect(await statusOf(unpushed, "wire")).toEqual({ state: "queued" });
	await leaves(unpushed, "sess-p", "parser fixed");
	expect(await statusOf(unpushed, "parse")).toMatchObject({ state: "done", outcome: "parser fixed", worker: { session: "sess-p" } });
	expect(taskShape(unpushed, "parse")?.color).toBe("green");
	await settle(unpushed);
	expect(await statusOf(unpushed, "wire")).toEqual({ state: "held", reason: "upstream branch not pushed" });
	expect(heldMail(unpushed)).toHaveLength(1);
	expect(unpushed.launches).toHaveLength(1);

	const pushed = fixture();
	await plan(pushed, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await landTask(pushed, "parse", "sess-p", "/clones/p");
	pushed.checkouts.set("/clones/p", { branch: "fix-parser", pushed: true });
	await leaves(pushed, "sess-p", "parser fixed");
	await settle(pushed);
	await settle(pushed);
	expect(pushed.launches).toHaveLength(2);
	expect(pushed.launches[1]).toMatchObject({ workspace: { mode: "isolated", repository: "tend", branch: "fix-parser" }, selection: { program: "codex" }, workflow: { owner: OWNER, node: "build" } });
	expect(pushed.launches[1]!.goal).toContain("parse: parser fixed");
	expect(await statusOf(pushed, "wire")).toMatchObject({ state: "started", worker: { slot: "slot-spawned-2", session: null } });
	expect(taskShape(pushed, "wire")?.color).toBe("accent");

	const refused = fixture();
	await plan(refused, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await landTask(refused, "parse", "sess-p");
	await leaves(refused, "sess-p", "parser fixed");
	refused.launching.refuses = 'The model "gpt-x" is not offered for codex.';
	await settle(refused);
	expect(await statusOf(refused, "wire")).toEqual({ state: "held", reason: 'The model "gpt-x" is not offered for codex.' });
	expect(taskShape(refused, "wire")?.color).toBe("brick");
});

test("a move arrow waits while the upstream Worker is busy, then moves that same Worker into the task's node once, briefed once; its leave ends the task", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "move" }]);
	await landTask(f, "parse", "sess-p");
	await leaves(f, "sess-p", "named the files");
	await settle(f);
	expect(f.moves.filter((each) => each.to === nodeStationId(OWNER, "build"))).toEqual([]);
	expect(await statusOf(f, "wire")).toEqual({ state: "queued" });

	rests(f, "sess-p");
	await settle(f);
	await settle(f);
	expect(f.moves.filter((each) => each.to === nodeStationId(OWNER, "build"))).toEqual([{ id: "sess-p", to: nodeStationId(OWNER, "build") }]);
	const briefs = f.mail.filter((each) => each.id === "sess-p" && each.tags?.[0] === "brief" && each.body.includes("Do wire."));
	expect(briefs).toHaveLength(1);
	expect(await statusOf(f, "wire")).toMatchObject({ state: "started", worker: { session: "sess-p" } });
	expect(f.launches).toHaveLength(1);
	expect(taskShape(f, "wire")).toMatchObject({ color: "accent", link: { session: "sess-p" } });

	await leaves(f, "sess-p", "wired");
	expect(await statusOf(f, "wire")).toMatchObject({ state: "done", outcome: "wired" });
	expect(await statusOf(f, "parse")).toMatchObject({ state: "done", outcome: "named the files" });
});

test("a task with two arrows into it waits until both tasks before it are done, then carries both outcomes", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE, SHIP], [{ from: "parse", to: "ship", kind: "spawn" }, { from: "wire", to: "ship", kind: "spawn" }]);
	expect(f.launches).toHaveLength(2);
	await landTask(f, "parse", "sess-p");
	await landTask(f, "wire", "sess-w");
	await leaves(f, "sess-p", "parsed");
	await settle(f);
	expect(await statusOf(f, "ship")).toEqual({ state: "queued" });
	expect(f.launches).toHaveLength(2);
	await leaves(f, "sess-w", "wired");
	await settle(f);
	expect(f.launches).toHaveLength(3);
	expect(f.launches[2]!.goal).toContain("parse: parsed");
	expect(f.launches[2]!.goal).toContain("wire: wired");
	expect((await statusOf(f, "ship")).state).toBe("started");
});

test("a failed task before holds the waiting task, its card turns brick and the orchestrator is mailed once with the ways out; startTask starts it fresh", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await landTask(f, "parse", "sess-p", "/clones/p");
	await leaves(f, "sess-p", "failed: the grammar is ambiguous");
	await settle(f);
	await settle(f);
	expect(await statusOf(f, "wire")).toEqual({ state: "held", reason: 'upstream task "parse" came to "failed: the grammar is ambiguous"' });
	expect(heldMail(f)).toHaveLength(1);
	expect(heldMail(f)[0]!.body).toContain('startTask { id: "wire" }');
	expect(heldMail(f)[0]!.body).toContain('cancelTask { id: "wire" }');
	expect([taskShape(f, "parse")?.color, taskShape(f, "wire")?.color]).toEqual(["brick", "brick"]);

	await expect(f.actions.cancelTask.run(f.tend, { id: "parse" } as never, props(OWNER))).rejects.toThrow("not queued or held");
	expect(await f.actions.startTask.run(f.tend, { id: "wire" } as never, props(OWNER))).toEqual({ id: "wire", state: "started" });
	expect(f.launches[1]).toMatchObject({ workspace: { mode: "default" }, workflow: { node: "build" } });
	await expect(f.actions.startTask.run(f.tend, { id: "wire" } as never, props(OWNER))).rejects.toThrow("not queued or held");
});

test("an archived upstream Worker counts as failed, and a move onto a Worker gone after its task was done holds", async () => {
	const archived = fixture();
	await plan(archived, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await landTask(archived, "parse", "sess-p");
	await archived.actions.removed(archived.tend, "sess-p");
	expect(await statusOf(archived, "parse")).toMatchObject({ state: "failed", outcome: "archived" });
	await settle(archived);
	expect(await statusOf(archived, "wire")).toMatchObject({ state: "held" });

	const gone = fixture();
	await plan(gone, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "move" }]);
	await landTask(gone, "parse", "sess-p");
	await leaves(gone, "sess-p", "named");
	gone.live.splice(1);
	await settle(gone);
	expect(await statusOf(gone, "wire")).toEqual({ state: "held", reason: "upstream Worker is gone" });
	expect(heldMail(gone)).toHaveLength(1);
});

test("a daemon that stops while a task is releasing completes it on the next tick without a second launch or a second brief", async () => {
	const spawned = fixture();
	await plan(spawned, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await landTask(spawned, "parse", "sess-p");
	await leaves(spawned, "sess-p", "parsed");
	spawned.launching.failsAfterAccepting = true;
	await settle(spawned);
	spawned.launching.failsAfterAccepting = false;
	expect(await statusOf(spawned, "wire")).toMatchObject({ state: "started", worker: { slot: "slot-spawned-2" } });
	await spawned.records.update(OWNER, (held) => ({ ...held, tasks: held.tasks.map((each) => (each.id === "wire" ? { ...each, status: { state: "releasing", at: "2026-09-30T12:00:00.000Z", kind: "spawn" } } : each)) }));
	const reloaded = spawned.restart();
	await settle(spawned, reloaded);
	await settle(spawned, reloaded);
	expect(spawned.launches).toHaveLength(2);
	expect(await statusOf(spawned, "wire")).toMatchObject({ state: "started", worker: { slot: "slot-spawned-2" } });

	const moved = fixture();
	await plan(moved, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "move" }]);
	await landTask(moved, "parse", "sess-p");
	await leaves(moved, "sess-p", "parsed");
	rests(moved, "sess-p");
	await moved.records.update(OWNER, (held) => ({ ...held, tasks: held.tasks.map((each) => (each.id === "wire" ? { ...each, status: { state: "releasing", at: "2026-09-30T12:00:00.000Z", kind: "move" } } : each)) }));
	const again = moved.restart();
	await settle(moved, again);
	await settle(moved, again);
	expect(moved.moves.filter((each) => each.to === nodeStationId(OWNER, "build"))).toHaveLength(1);
	expect(moved.mail.filter((each) => each.id === "sess-p" && each.body.includes("Do wire."))).toHaveLength(1);
	expect(await statusOf(moved, "wire")).toMatchObject({ state: "started", worker: { session: "sess-p" } });
});

test("a cancel racing a release either wins and nothing launches, or loses to a release already under way", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await landTask(f, "parse", "sess-p");
	await leaves(f, "sess-p", "parsed");
	const [, cancel] = await Promise.allSettled([settle(f), f.actions.cancelTask.run(f.tend, { id: "wire" } as never, props(OWNER))]);
	expect([["fulfilled", "cancelled", 1], ["rejected", "started", 2]]).toContainEqual([cancel.status, (await statusOf(f, "wire")).state, f.launches.length]);

	const first = fixture();
	await plan(first, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await first.actions.cancelTask.run(first.tend, { id: "wire" } as never, props(OWNER));
	await landTask(first, "parse", "sess-p");
	await leaves(first, "sess-p", "parsed");
	await settle(first);
	expect(await statusOf(first, "wire")).toEqual({ state: "cancelled" });
	expect(first.launches).toHaveLength(1);
});

test("a version-3 record reads with no tasks, and orchestrator removal drops its queued tasks with the record", async () => {
	const { mkdirSync, writeFileSync } = await import("node:fs");
	const f = fixture();
	mkdirSync(f.records.root, { recursive: true });
	const edge = { from: "research", to: "build", shape: "a1", kind: "spawn", taken: [] };
	writeFileSync(join(f.records.root, `${OWNER}.json`), JSON.stringify({ version: 3, workflow: { owner: OWNER, board: "plan", nodes: [], edges: [edge] } }));
	expect(await f.record()).toMatchObject({ edges: [{ from: "research", to: "build", kind: "spawn", taken: [] }], tasks: [], taskArrows: [] });

	await f.actions.removed(f.tend, OWNER);
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await f.actions.removed(f.tend, OWNER);
	expect(await f.records.read(OWNER)).toBeNull();
});

const archivedBeforeLanding = async (f: ReturnType<typeof fixture>, slot: string) => {
	const index = f.entries.findIndex((entry) => entry.slot === slot);
	f.entries[index] = { ...f.entries[index]!, archived: true };
	await f.actions.slotRetired(f.tend, slot);
};

const handoffsOf = (f: ReturnType<typeof fixture>): string[] => (existsSync(f.records.handoffs(OWNER)) ? readdirSync(f.records.handoffs(OWNER)) : []);

const told = (f: ReturnType<typeof fixture>) => f.mail.filter((each) => each.id === OWNER && each.tags?.[0] === "spawn-failed");

test("a task whose Worker is archived before it lands fails, the task waiting on it holds with one mail to the orchestrator, and a late landing moves nothing", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await archivedBeforeLanding(f, "slot-spawned-1");
	expect(await statusOf(f, "parse")).toEqual({ state: "failed", worker: { slot: "slot-spawned-1", session: null }, outcome: "archived before it landed" });
	expect(taskShape(f, "parse")?.color).toBe("brick");
	await settle(f);
	await settle(f);
	expect(await statusOf(f, "wire")).toEqual({ state: "held", reason: 'upstream task "parse" came to "archived before it landed"' });
	expect(heldMail(f)).toHaveLength(1);

	const moved = f.moves.length;
	await f.actions.landed(f.tend, { slot: "slot-spawned-1", sessionId: "sess-late" });
	expect(f.moves.length).toBe(moved);
	expect((await f.record()).nodes.flatMap((node) => node.stays)).toEqual([]);
});

test("a task whose accepted Worker is archived while the task is still releasing fails, and the next tick neither starts it nor launches again", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	await landTask(f, "parse", "sess-p");
	await leaves(f, "sess-p", "parsed");
	await settle(f);
	await f.records.update(OWNER, (held) => ({ ...held, tasks: held.tasks.map((each) => (each.id === "wire" ? { ...each, status: { state: "releasing", at: "2026-09-30T12:00:00.000Z", kind: "spawn" } } : each)) }));
	await archivedBeforeLanding(f, "slot-spawned-2");
	expect(await statusOf(f, "wire")).toMatchObject({ state: "failed", worker: { slot: "slot-spawned-2" }, outcome: "archived before it landed" });
	await settle(f);
	expect(await statusOf(f, "wire")).toMatchObject({ state: "failed" });
	expect(f.launches).toHaveLength(2);
});

test("a task's Worker archived after it landed but before the task knew its session fails by its slot", async () => {
	const f = fixture();
	await plan(f, [PARSE], []);
	const index = f.entries.findIndex((entry) => entry.slot === "slot-spawned-1");
	f.entries[index] = { ...f.entries[index]!, sessionId: "sess-p" };
	await f.actions.removed(f.tend, "sess-p");
	expect(await statusOf(f, "parse")).toMatchObject({ state: "failed", worker: { slot: "slot-spawned-1" }, outcome: "archived" });
});

test("a Worker a spawn arrow started, archived before it lands: the caller's stay stays open but records its child failed, the node turns brick, the orchestrator is told once, and the handoff it carried is discarded", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	await f.actions.next.run(f.tend, { node: "build", outcome: "three files named", handoff: { name: "findings", text: "focus.ts" } } as never, props("sess-r"));
	expect(handoffsOf(f)).toHaveLength(1);

	await archivedBeforeLanding(f, "slot-spawned-1");
	await f.actions.slotRetired(f.tend, "slot-spawned-1");
	expect((await f.record()).nodes[0]!.stays).toEqual([{ session: "sess-r", enteredAt: "2026-09-30T12:00:00.000Z", spawned: "slot-spawned-1", spawnFailed: "archived before it landed", outcome: "three files named" }]);
	expect(stageShape(f, "research")).toMatchObject({ color: "brick" });
	expect(chipShape(f, "research", "sess-r")).toMatchObject({ link: { session: "sess-r" } });
	expect(told(f)).toHaveLength(1);
	expect(told(f)[0]!.body).toContain("slot-spawned-1");
	expect(handoffsOf(f)).toEqual([]);
	await expect(f.actions.next.run(f.tend, { node: "build", handoff: { name: "findings", text: "focus.ts" } } as never, props("sess-r"))).rejects.toThrow("already started slot-spawned-1");
});

test("a Worker delegated into a node and archived before it lands leaves no handoff behind", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	const { workflow } = await spawnOf(f, "sess-r", { role: "background", node: "build", handoff: { name: "findings", text: "focus.ts" } });
	f.entries.push(worker("slot-d", undefined, { launch: { workspace: { mode: "conversation" }, workflow } }));
	expect(handoffsOf(f)).toHaveLength(1);
	await archivedBeforeLanding(f, "slot-d");
	expect(handoffsOf(f)).toEqual([]);
	expect(told(f)).toEqual([]);
});

const launchFails = (f: ReturnType<typeof fixture>, slot: string) => {
	const index = f.entries.findIndex((entry) => entry.slot === slot);
	f.entries[index] = { ...f.entries[index]!, launchFailure: { at: "2026-09-30T12:00:00.000Z", message: "The clone failed." } };
};

test("a task whose Worker's launch fails fails at once, the task waiting on it holds with one mail, and the failed slot stays for the person", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	launchFails(f, "slot-spawned-1");
	await settle(f);
	await settle(f);
	expect(await statusOf(f, "parse")).toEqual({ state: "failed", worker: { slot: "slot-spawned-1", session: null }, outcome: "failed to launch" });
	expect(await statusOf(f, "wire")).toEqual({ state: "held", reason: 'upstream task "parse" came to "failed to launch"' });
	expect(heldMail(f)).toHaveLength(1);
	expect(f.entries.find((entry) => entry.slot === "slot-spawned-1")?.archived).toBeUndefined();
});

test("a Worker a spawn arrow started whose launch fails marks the caller's child failed and tells the orchestrator once; its handoff stays for a retry until the slot is archived", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	await f.actions.next.run(f.tend, { node: "build", outcome: "three files named", handoff: { name: "findings", text: "focus.ts" } } as never, props("sess-r"));
	launchFails(f, "slot-spawned-1");
	await settle(f);
	await settle(f);
	expect((await f.record()).nodes[0]!.stays[0]).toMatchObject({ spawned: "slot-spawned-1", spawnFailed: "failed to launch" });
	expect(stageShape(f, "research")?.color).toBe("brick");
	expect(told(f)).toHaveLength(1);
	expect(handoffsOf(f)).toHaveLength(1);
	await archivedBeforeLanding(f, "slot-spawned-1");
	expect(handoffsOf(f)).toEqual([]);
	expect(told(f)).toHaveLength(1);
});

const retried = (f: ReturnType<typeof fixture>, failed: string, slot: string) => {
	const was = f.entries.find((entry) => entry.slot === failed)!;
	const launch = { workspace: { mode: "conversation" as const }, workflow: (was.launch ?? was.recipe)!.workflow! };
	f.entries.push(worker(slot, undefined, { launch, retryOf: failed, supervisor: was.supervisor, origin: was.origin }));
};

const landsAs = async (f: ReturnType<typeof fixture>, slot: string, session: string) => {
	const index = f.entries.findIndex((entry) => entry.slot === slot);
	f.entries[index] = { ...f.entries[index]!, sessionId: session };
	f.live.push(conversing(session, "running"));
	await f.actions.landed(f.tend, { slot, sessionId: session });
};

test("a retry of a task's failed launch takes the task back: it is started again on the retry, the task holding on it waits again without another mail, and the retry lands in the task's node", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	launchFails(f, "slot-spawned-1");
	await settle(f);
	await settle(f);
	expect(heldMail(f)).toHaveLength(1);

	retried(f, "slot-spawned-1", "slot-retry");
	await settle(f);
	expect(await statusOf(f, "parse")).toEqual({ state: "started", worker: { slot: "slot-retry", session: null } });
	expect(await statusOf(f, "wire")).toEqual({ state: "queued" });
	expect(taskShape(f, "parse")?.color).toBe("accent");

	await landsAs(f, "slot-retry", "sess-p");
	expect(f.moves.at(-1)).toEqual({ id: "sess-p", to: nodeStationId(OWNER, "research") });
	expect(await statusOf(f, "parse")).toEqual({ state: "started", worker: { slot: "slot-retry", session: "sess-p" } });
	await leaves(f, "sess-p", "parsed");
	await settle(f);
	expect((await statusOf(f, "wire")).state).toBe("started");
	expect(heldMail(f)).toHaveLength(1);
});

test("a retry landing before the loop sees it still takes its task back", async () => {
	const f = fixture();
	await plan(f, [PARSE], []);
	launchFails(f, "slot-spawned-1");
	await settle(f);
	retried(f, "slot-spawned-1", "slot-retry");
	await landsAs(f, "slot-retry", "sess-p");
	expect(await statusOf(f, "parse")).toEqual({ state: "started", worker: { slot: "slot-retry", session: "sess-p" } });
});

test("a retry of a spawned Worker's failed launch is the caller's child again, keeps the handoff past the failed slot's archive, and is handed it on landing", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	await f.actions.next.run(f.tend, { node: "build", outcome: "three files named", handoff: { name: "findings", text: "focus.ts" } } as never, props("sess-r"));
	launchFails(f, "slot-spawned-1");
	await settle(f);
	retried(f, "slot-spawned-1", "slot-retry");
	await archivedBeforeLanding(f, "slot-spawned-1");
	expect(handoffsOf(f)).toHaveLength(1);
	await settle(f);
	expect((await f.record()).nodes[0]!.stays).toEqual([{ session: "sess-r", enteredAt: "2026-09-30T12:00:00.000Z", spawned: "slot-retry", outcome: "three files named" }]);
	expect(stageShape(f, "research")?.color).toBe("green");
	expect(told(f)).toHaveLength(1);

	await landsAs(f, "slot-retry", "sess-b");
	expect(f.moves.at(-1)).toEqual({ id: "sess-b", to: nodeStationId(OWNER, "build") });
	expect(f.mail.some((each) => each.id === "sess-b" && each.body.includes("focus.ts") && each.tags?.[0] === "handoff")).toBe(true);
});

test("a queued task starts on its node's program, model and effort as they stand when it is released, not when it was planned", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "spawn" }]);
	const redefined = { ...stages, nodes: stages.nodes.map((node) => (node.id === "build" ? { ...node, program: "pi", model: "kimi", thinkingLevel: "low" } : node)) };
	await f.actions.defineWorkflow.run(f.tend, redefined as never, props(OWNER));
	await landTask(f, "parse", "sess-p");
	await leaves(f, "sess-p", "parsed");
	await settle(f);
	expect(f.launches[1]).toMatchObject({ selection: { program: "pi", model: "kimi", thinkingLevel: "low" }, workflow: { node: "build" } });
});

test("a Worker that departed counts as gone: a move onto it holds", async () => {
	const f = fixture();
	await plan(f, [PARSE, WIRE], [{ from: "parse", to: "wire", kind: "move" }]);
	await landTask(f, "parse", "sess-p");
	await leaves(f, "sess-p", "named");
	rests(f, "sess-p");
	const index = f.entries.findIndex((entry) => entry.sessionId === "sess-p");
	f.entries[index] = { ...f.entries[index]!, departed: true };
	await settle(f);
	expect(await statusOf(f, "wire")).toEqual({ state: "held", reason: "upstream Worker is gone" });
});

test("a workflow drawn by its agent before Workers drew it is adopted on the next tick: its nodes, edges and tasks are kept, edges from the orchestrator are inferred into the stages Workers entered without one, the agent's stage, arrow and card shapes give way to Workers' drawing, its other shapes stay, and the orchestrator is told what was inferred", async () => {
	const { mkdirSync, writeFileSync } = await import("node:fs");
	const old = (id: string) => `wf-${createHash("sha256").update(OWNER).digest("hex").slice(0, 8)}-${id}`;
	const note = box("note", "Questions for Brian", 1400, 0);
	const heading = { id: "tasks-heading", kind: "text", x: 0, y: 260, text: "Tasks" } as BoardShape;
	const outsideLabel = { id: "aside", kind: "text", x: 0, y: 700, text: "Later" } as BoardShape;
	const f = fixture([
		{ id: old("frame"), kind: "rect", x: 0, y: 0, w: 800, h: 400, color: "muted" } as BoardShape,
		{ id: old("caption"), kind: "text", x: 12, y: 6, text: "wheel fix" } as BoardShape,
		box("b1", "Research"), box("b2", "Build", 240), arrow("a1", "b1", "b2"), box("c1", "Parse", 0, 300), box("c2", "Wire", 240, 300), arrow("t1", "c1", "c2"),
		{ id: old("owner"), kind: "rect", x: 0, y: 420, w: 184, h: 64, text: "orchestrator" } as BoardShape,
		{ id: old("build-1234abcd"), kind: "rect", x: 240, y: 80, w: 160, h: 56 } as BoardShape,
		note, heading, outsideLabel,
	]);
	mkdirSync(f.records.root, { recursive: true });
	const stay = (session: string) => ({ session, enteredAt: "2026-09-30T12:00:00.000Z" });
	writeFileSync(join(f.records.root, `${OWNER}.json`), JSON.stringify({
		version: 4,
		workflow: {
			owner: OWNER, board: "plan", name: "wheel fix",
			nodes: [{ id: "research", title: "Research", shape: "b1", prompt: "p", stays: [stay("sess-r")] }, { id: "build", title: "Build", shape: "b2", prompt: "p", stays: [stay("sess-b"), stay("sess-d")] }],
			edges: [{ from: "research", to: "build", shape: "a1", kind: "spawn", taken: [{ session: "sess-b", at: "2026-09-30T12:00:00.000Z" }] }],
			tasks: [{ id: "parse", shape: "c1", goal: "g", node: "research", status: { state: "started", worker: { slot: "slot-r", session: "sess-r" } } }, { id: "wire", shape: "c2", goal: "g", node: "build", status: { state: "queued" } }],
			taskArrows: [{ from: "parse", to: "wire", kind: "spawn", shape: "t1" }],
			frame: "drawn", ownerCard: "drawn",
		},
	}));
	const adopted = await f.record();
	expect(adopted.edges.map((edge) => [edge.from, edge.to, edge.taken.map((each) => each.session)])).toEqual([["research", "build", ["sess-b"]], ["orchestrator", "research", ["sess-r"]], ["orchestrator", "build", ["sess-d"]]]);
	expect(adopted.tasks.map((each) => each.id)).toEqual(["parse", "wire"]);

	await settle(f);
	expect(f.shapes.filter((shape) => shape.drawnBy !== "workers").map((shape) => shape.id)).toEqual(["note", "aside"]);
	expect(f.shape("note")).toEqual(note);
	expect(f.shape(frameShapeId(adopted))).toBeUndefined();
	expect(f.shape(frameSideShapeId(adopted, "top"))).toMatchObject({ from: { x: 0, y: 0 }, drawnBy: "workers" });
	expect(f.shape(old("owner"))).toBeUndefined();
	expect(stageShape(f, "build")).toMatchObject({ text: "Build" });
	expect(edgeShape(f, "orchestrator", "build")).toMatchObject({ color: "green" });
	expect(taskShape(f, "parse")).toMatchObject({ link: { session: "sess-r" } });
	expect(f.mail.filter((each) => each.id === OWNER && each.tags?.[0] === "workflow").map((each) => each.body)).toEqual([expect.stringContaining("orchestrator → research, orchestrator → build")]);
	expect(f.mail.at(-1)!.body).toContain('removed the loose text you had drawn inside the old frame: "Tasks".');
	const after = await f.record();
	expect(after).toMatchObject({ notes: [], drawing: { place: { kind: "at", x: 0, y: 0 }, replaced: [] } });
	const mails = f.mail.length;
	await settle(f);
	expect(f.mail.length).toBe(mails);
});

test("adopting a version-4 workflow infers no edge from the orchestrator into a stage a task arrow brought its Worker into", async () => {
	const { mkdirSync, writeFileSync } = await import("node:fs");
	const f = fixture();
	mkdirSync(f.records.root, { recursive: true });
	const stay = (session: string) => ({ session, enteredAt: "2026-09-30T12:00:00.000Z" });
	const started = (session: string) => ({ state: "started", worker: { slot: `slot-${session}`, session } });
	writeFileSync(join(f.records.root, `${OWNER}.json`), JSON.stringify({
		version: 4,
		workflow: {
			owner: OWNER, board: "plan", name: "wheel fix",
			nodes: [
				{ id: "research", title: "Research", shape: "b1", prompt: "p", stays: [stay("sess-r")] },
				{ id: "build", title: "Build", shape: "b2", prompt: "p", stays: [stay("sess-w")] },
				{ id: "review", title: "Review", shape: "b3", prompt: "p", stays: [stay("sess-r")] },
			],
			edges: [{ from: "research", to: "build", shape: "a1", kind: "spawn", taken: [] }, { from: "build", to: "review", shape: "a2", kind: "move", taken: [] }],
			tasks: [
				{ id: "parse", shape: "c1", goal: "g", node: "research", status: started("sess-r") },
				{ id: "wire", shape: "c2", goal: "g", node: "build", status: started("sess-w") },
				{ id: "check", shape: "c3", goal: "g", node: "review", status: started("sess-r") },
			],
			taskArrows: [{ from: "parse", to: "wire", kind: "spawn", shape: "t1" }, { from: "parse", to: "check", kind: "move", shape: "t2" }],
		},
	}));
	const adopted = await f.record();
	expect(adopted.edges.filter((edge) => edge.from === "orchestrator").map((edge) => [edge.to, edge.taken.map((each) => each.session)])).toEqual([["research", ["sess-r"]]]);
});

test("adopting a version-4 workflow mails the orchestrator once, even when a tick and a landing draw it at the same moment", async () => {
	const { mkdirSync, writeFileSync } = await import("node:fs");
	const f = fixture([box("b1", "Research")]);
	mkdirSync(f.records.root, { recursive: true });
	writeFileSync(join(f.records.root, `${OWNER}.json`), JSON.stringify({
		version: 4,
		workflow: { owner: OWNER, board: "plan", name: "wheel fix", nodes: [{ id: "research", title: "Research", shape: "b1", prompt: "p", stays: [{ session: "sess-r", enteredAt: "2026-09-30T12:00:00.000Z" }] }], edges: [], tasks: [], taskArrows: [] },
	}));
	await Promise.all([settle(f), settle(f), land(f, "slot-x", "sess-x", "research")]);
	expect(f.mail.filter((each) => each.tags?.[0] === "workflow")).toHaveLength(1);
	expect(chipShape(f, "research", "sess-x")).toBeDefined();
});

test("adopting a version-4 workflow keeps text anchored to a page, whose offsets only look like a place inside the old frame", async () => {
	const { mkdirSync, writeFileSync } = await import("node:fs");
	const page = { id: "notes", kind: "html", x: 2000, y: 2000, w: 400, h: 300, html: "<p id=\"p1\">x</p>" } as BoardShape;
	const pinned = { id: "pinned", kind: "text", x: 10, y: 10, text: "Ask Brian", anchor: { page: "notes", element: "p1" } } as BoardShape;
	const f = fixture([
		{ id: `wf-${createHash("sha256").update(OWNER).digest("hex").slice(0, 8)}-frame`, kind: "rect", x: 0, y: 0, w: 800, h: 400, color: "muted" } as BoardShape,
		box("b1", "Research"), page, pinned,
	]);
	mkdirSync(f.records.root, { recursive: true });
	writeFileSync(join(f.records.root, `${OWNER}.json`), JSON.stringify({
		version: 4,
		workflow: { owner: OWNER, board: "plan", name: "wheel fix", nodes: [{ id: "research", title: "Research", shape: "b1", prompt: "p", stays: [] }], edges: [], tasks: [], taskArrows: [] },
	}));
	await settle(f);
	expect(f.shape("pinned")).toEqual(pinned);
	expect(f.mail.map((each) => each.body).join("\n")).not.toContain("Ask Brian");
});

test("once a workflow is drawn, Workers takes a shape for its own only when it carries both drawnBy \"workers\" and the workflow's id prefix: a look-alike id the agent drew, or another drawer's shape, stays", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const record = await f.record();
	const lookalike = box(`${shapePrefix(record)}-mine`, "my own note", 2000, 0);
	const elsewhere = { ...box("wf-00000000-n-x", "another workflow's stage", 2000, 200), drawnBy: "workers" } as BoardShape;
	const stale = { ...box(`${shapePrefix(record)}-n-gone`, "a stage Workers drew before", 2000, 400), drawnBy: "workers" } as BoardShape;
	f.shapes.push(lookalike, elsewhere, stale);
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	expect(f.shape(lookalike.id)).toEqual(lookalike);
	expect(f.shape(elsewhere.id)).toEqual(elsewhere);
	expect(f.shape(stale.id)).toBeUndefined();
});

test("moving a workflow to another board draws it there, removes Workers' own drawing from the old board, leaves the agent's shapes there, and says so", async () => {
	const note = box("note", "mine", 2000, 0);
	const f = fixture([note]);
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	const before = drawnByWorkers(f).length;
	expect(before).toBeGreaterThan(0);
	const answer = await f.actions.defineWorkflow.run(f.tend, { ...stages, board: "wheel" } as never, props(OWNER)) as { movedFrom?: string; board: string };
	expect(answer.board).toBe("wheel");
	expect(answer.movedFrom).toBe(`Workers drew the workflow on this board and removed its old drawing (${before} shapes) from board "plan"; what you drew there yourself stays.`);
	expect(f.shapes).toEqual([note]);
	expect(f.boardShapes("wheel").filter((shape) => shape.drawnBy === "workers")).toHaveLength(before);
	const again = await f.actions.defineWorkflow.run(f.tend, { ...stages, board: "wheel" } as never, props(OWNER));
	expect(again).not.toHaveProperty("movedFrom");
});

const erase = (f: ReturnType<typeof fixture>, from: string, to: string) => f.shapes.splice(f.shapes.findIndex((shape) => shape.id === edgeShapeId({ owner: OWNER }, { from, to })), 1);

test("an arrow erased on the board is read as a removed edge: next refuses it, the owner is told once, and later draws leave it erased", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, { board: "plan", name: "w", nodes: [node("a"), node("b")], edges: [edge("orchestrator", "a", "spawn"), edge("a", "b", "spawn"), edge("orchestrator", "b", "spawn")] } as never, props(OWNER));
	await land(f, "slot-a", "sess-a", "a");
	erase(f, "a", "b");

	await expect(f.actions.next.run(f.tend, { node: "b" } as never, props("sess-a"))).rejects.toThrow('No edge leads from "a" to "b"');
	expect((await f.record()).edges.map((each) => `${each.from}→${each.to}`)).toEqual(["orchestrator→a", "orchestrator→b"]);
	expect(f.mail.filter((each) => each.id === OWNER && each.tags?.[0] === "workflow").map((each) => each.body)).toEqual(["The arrow a → b was erased on the board; the workflow no longer has that edge."]);

	await expect(spawnOf(f, "sess-a", { role: "background", node: "b" })).rejects.toThrow('No edge leads from "a" to "b"');
	await land(f, "slot-a2", "sess-a2", "a");
	expect(edgeShape(f, "a", "b")).toBeUndefined();
	expect(f.mail.filter((each) => each.body.includes("was erased"))).toHaveLength(1);
});

test("erasing the only arrow into a stage draws it back and tells the owner the stage would hang off nothing", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, { board: "plan", name: "w", nodes: [node("a"), node("b")], edges: [edge("orchestrator", "a", "spawn"), edge("a", "b", "spawn")] } as never, props(OWNER));
	await land(f, "slot-a", "sess-a", "a");
	erase(f, "a", "b");

	expect(await f.actions.next.run(f.tend, { node: "b" } as never, props("sess-a"))).toMatchObject({ node: "b" });
	expect((await f.record()).edges).toHaveLength(2);
	expect(edgeShape(f, "a", "b")).toBeDefined();
	expect(f.mail.filter((each) => each.id === OWNER && each.tags?.[0] === "workflow").map((each) => each.body)).toEqual(["The arrow a → b was put back: without it node b hangs off nothing."]);
});
