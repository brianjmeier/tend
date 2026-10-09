import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local, type ActionProps, type BoardOp, type Tend } from "tend";
import { zellij } from "tend/terminals";

import { opt } from "../lib/decode";
import type { RosterEntry } from "../lib/roster-entry";
import { workflowActions, type SpawnLaunch } from "./workflow-actions";
import { handoffStore } from "./workflow-handoff";
import { captionShapeId, chipShapeId, frameShapeId, ownerShapeId, type BoardShape } from "./workflow-board";
import { nodeStationId, workflowRecords, type WorkflowRecord } from "./workflow-record";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-workflow-")); temps.push(path); return path; };

const OWNER = "sess-owner";
const box = (id: string, text: string | undefined, x = 0): BoardShape => ({ id, kind: "rect", x, y: 0, w: 160, h: 72, ...(text === undefined ? {} : { text }) } as BoardShape);
const arrow = (id: string, from: string, to: string): BoardShape => ({ id, kind: "arrow", from, to } as BoardShape);

const fakeTend = (shapes: BoardShape[]) => {
	const hosted: { directory: string; owner: { session: string; stationId: string }; expectedStationId: string }[] = [];
	const released: string[] = [];
	const moves: { id: string; to: string }[] = [];
	const mail: { id: string; body: string; delivery: "queue" | "steer"; tags?: string[] }[] = [];
	const replaced = (id: string, change: (shape: BoardShape) => BoardShape) => shapes.splice(0, shapes.length, ...shapes.map((shape) => (shape.id === id ? change(shape) : shape)));
	const apply = (op: BoardOp) => {
		if (op.op === "add") shapes.splice(op.at ?? shapes.length, 0, op.shape);
		if (op.op === "remove") shapes.splice(0, shapes.length, ...shapes.filter((shape) => shape.id !== op.id));
		if (op.op === "set") replaced(op.id, (shape) => ({ ...shape, ...op.fields }) as BoardShape);
		if (op.op === "link") replaced(op.id, (shape) => ({ ...shape, link: "to" in op ? { to: op.to } : { session: op.session } }));
		if (op.op === "unlink") replaced(op.id, ({ link: _, ...rest }) => rest as BoardShape);
	};
	const tend = {
		board: {
			read: async (input: { board: string }) => ({ boards: { [input.board]: { revision: 1, shapes: [...shapes] } } }),
			patch: async (input: { ops: BoardOp[] }) => { for (const op of input.ops) apply(op); return {}; },
		},
		sessions: {
			move: async (id: string, to: string) => { moves.push({ id, to }); },
			send: async (input: { id: string; body: string; delivery: "queue" | "steer"; tags?: string[] }) => { mail.push(input); },
		},
		stations: {
			host: async (input: (typeof hosted)[number]) => { hosted.push(input); return { stationId: input.expectedStationId, fingerprint: "fp", revision: hosted.length }; },
			release: async (input: { stationId: string }) => { released.push(input.stationId); },
		},
	} as unknown as Tend<unknown, unknown>;
	return { tend, hosted, released, moves, mail, shapes, shape: (id: string) => shapes.find((shape) => shape.id === id) };
};

const props = (sessionId: string | null): ActionProps => ({
	machine: "local", id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null, checked: null, agentChoice: { kind: "not-requested" },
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
	let identities = 0;
	const newId = () => `handoff-${++identities}`;
	const launches: SpawnLaunch[] = [];
	const launching = { failsAfterAccepting: false };
	const launch = async (_tend: unknown, _ctx: ActionProps, spawn: SpawnLaunch) => {
		launches.push(spawn);
		const accepted = entries.find((entry) => entry.requestId === spawn.requestId);
		if (accepted !== undefined) return { slot: accepted.slot };
		const slot = `slot-spawned-${launches.length}`;
		entries.push(worker(slot, undefined, { origin: { kind: "session", sessionId: spawn.owner }, supervisor: spawn.owner, requestId: spawn.requestId, goal: spawn.goal, recipe: { workspace: { mode: "conversation" }, ...opt("program", spawn.selection.program), workflow: spawn.workflow } }));
		if (launching.failsAfterAccepting) throw new Error("The daemon stopped.");
		return { slot };
	};
	const restart = () => workflowActions({ home: "workers", machine: local({ terminal: zellij() }), offeredPrograms: ["pi", "claude-code", "codex", "opencode"], records, roster: { entries: async () => entries }, now: () => "2026-09-30T12:00:00.000Z", newId, launch });
	const actions = restart();
	const record = async (): Promise<WorkflowRecord> => (await records.read(OWNER))!;
	return { ...faked, entries, records, actions, restart, record, launches, launching };
};

const stages = {
	board: "plan",
	name: "wheel fix",
	nodes: [
		{ id: "research", shape: "b1", prompt: "Name the files the change touches.", program: "claude-code", model: "opus", thinkingLevel: "high", produces: [{ name: "findings", kind: "text", description: "The files, one line each." }] },
		{ id: "build", shape: "b2", prompt: "Build what research named.", program: "codex" },
		{ id: "review", shape: "b3", prompt: "Review the diff." },
	],
	edges: [{ from: "research", to: "build", kind: "move", handoff: { name: "findings" } }, { from: "build", to: "review", kind: "move" }],
};

const land = async (f: ReturnType<typeof fixture>, slot: string, session: string, node: string, from: string = OWNER, handoff?: { name: string; text: string }) => {
	const delegation = await f.actions.delegating(props(from), { role: "background", node, ...(handoff === undefined ? {} : { handoff }) });
	const recipe = { workspace: { mode: "conversation" as const }, workflow: f.actions.carry(delegation) };
	f.entries.push(worker(slot, session, { recipe, ...(from === OWNER ? {} : { supervisor: from, origin: { kind: "session", sessionId: from } }) }));
	await f.actions.landed(f.tend, { slot, sessionId: session });
	return { delegation, recipe };
};

test("defineWorkflow hosts one station per box for its orchestrator, titles from the labels, programs per node, edges from the drawn arrows, and draws the frame, muted boxes and the orchestrator card", async () => {
	const f = fixture();
	await expect(f.actions.defineWorkflow.run(f.tend, stages as never, props(null))).rejects.toThrow("Only an agent's session");
	await expect(f.actions.defineWorkflow.run(f.tend, { board: "plan", nodes: [] } as never, props(OWNER))).rejects.toThrow("1–12 nodes");
	await expect(f.actions.defineWorkflow.run(f.tend, { board: "plan", nodes: [{ id: "a", shape: "b1", prompt: "x", program: "gemini" }] } as never, props(OWNER))).rejects.toThrow('names the program "gemini"');
	await expect(f.actions.defineWorkflow.run(f.tend, { board: "plan", nodes: [{ id: "a", shape: "a1", prompt: "x" }], edges: [] } as never, props(OWNER))).rejects.toThrow("is not a box");
	await expect(f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [{ from: "research", to: "review", kind: "move", handoff: { name: "findings" } }] } as never, props(OWNER))).rejects.toThrow("Draw an arrow");
	await expect(f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [{ from: "build", to: "review", kind: "move", handoff: { name: "diff" } }] } as never, props(OWNER))).rejects.toThrow('produces no "diff"');
	await expect(f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [{ from: "research", to: "build" }, stages.edges[1]] } as never, props(OWNER))).rejects.toThrow("needs a kind: move or spawn");
	await expect(f.actions.defineWorkflow.run(f.tend, { ...stages, edges: [stages.edges[0]] } as never, props(OWNER))).rejects.toThrow('The arrow "a2" from build to review is not in edges');
	expect(f.hosted).toEqual([]);

	const answer = await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER)) as { nodes: { id: string; title: string; program?: string }[] };
	expect(answer.nodes).toEqual([{ id: "research", title: "Research", program: "claude-code" }, { id: "build", title: "Build", program: "codex" }, { id: "review", title: "Review" }]);
	expect(f.hosted.map((each) => [each.expectedStationId, each.owner])).toEqual(["research", "build", "review"].map((id) => [nodeStationId(OWNER, id), { session: OWNER, stationId: "workers" }]));
	const tree = readFileSync(join(f.hosted[0]!.directory, "tend.station.ts"), "utf8");
	expect(tree).toContain(`id: "${nodeStationId(OWNER, "research")}"`);
	expect(tree).toContain('["actions.workers.next","actions.workers.leave","actions.workers.delegate"]');
	expect(tree).toContain("machine: local({ terminal: zellij() })");

	const record = await f.record();
	expect(record.edges.map((edge) => [edge.from, edge.to, edge.shape, edge.kind, edge.handoff?.name])).toEqual([["research", "build", "a1", "move", "findings"], ["build", "review", "a2", "move", undefined]]);
	expect([f.shape("a1"), f.shape("a2")]).toMatchObject([{ text: "move" }, { text: "move" }]);
	expect(["b1", "b2", "b3"].map((id) => f.shape(id)?.color)).toEqual(["muted", "muted", "muted"]);
	expect(f.shapes[0]!.id).toBe(frameShapeId(record));
	expect(f.shape(captionShapeId(record))).toMatchObject({ text: "wheel fix" });
	expect(f.shape(ownerShapeId(record))?.link).toEqual({ session: OWNER });
	expect(record.frame).toBe("drawn");
});

test("delegate { node } starts on the node's program, model and effort unless named, lands in the node, is told its brief, and the box opens it", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await expect(f.actions.delegating(props(OWNER), { role: "frontline", node: "research" })).rejects.toThrow("background");
	await expect(f.actions.delegating(props(OWNER), { role: "background", node: "deploy" })).rejects.toThrow('no node "deploy"');
	expect(await f.actions.delegating(props(OWNER), { role: "background", node: "build", program: "pi" })).toMatchObject({ program: "pi" });
	expect(await f.actions.delegating(props(OWNER), { role: "background", node: "build", program: "pi" })).not.toHaveProperty("model");

	const { delegation } = await land(f, "slot-r", "sess-r", "research");
	expect(delegation).toMatchObject({ program: "claude-code", model: "opus", thinkingLevel: "high" });
	expect(f.moves).toEqual([{ id: "sess-r", to: nodeStationId(OWNER, "research") }]);
	expect(f.mail.at(-1)).toMatchObject({ id: "sess-r", tags: ["brief"] });
	expect(f.mail.at(-1)!.body).toContain("Name the files the change touches.");
	expect((await f.record()).nodes[0]!.stays).toEqual([{ session: "sess-r", enteredAt: "2026-09-30T12:00:00.000Z" }]);
	expect(f.shape("b1")).toMatchObject({ color: "accent", link: { session: "sess-r" } });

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
	const handoffs = handoffStore(f.records.handoffs(OWNER));
	expect(readdirSync(f.records.handoffs(OWNER)).map((id) => handoffs.read(id)).map((each) => [each?.name, each?.body, each?.producedBy, each?.deliveredTo?.session])).toEqual([["findings", "focus.ts\nwheel.ts", "sess-r", "sess-r"]]);
	expect(f.mail.some((each) => each.id === "sess-r" && each.body.includes("focus.ts\nwheel.ts") && each.tags?.[0] === "handoff")).toBe(true);
	expect(f.shape("a1")?.color).toBe("green");
	expect(f.shape("b1")).toMatchObject({ color: "green", link: { session: "sess-r" } });
	expect(f.shape("b2")).toMatchObject({ color: "accent", link: { session: "sess-r" } });

	await expect(f.actions.next.run(f.tend, { node: "research" } as never, props("sess-r"))).rejects.toThrow('No arrow leads from "build" to "research"');
	expect((await f.record()).edges).toHaveLength(2);

	await f.actions.leave.run(f.tend, { outcome: "failed: the wheel still stutters" } as never, props("sess-r"));
	expect(f.moves.at(-1)).toEqual({ id: "sess-r", to: "workers" });
	expect(f.mail.at(-1)).toEqual({ id: OWNER, body: 'sess-r left "Build": failed: the wheel still stutters', delivery: "queue", tags: ["left"] });
	expect(f.shape("b2")?.color).toBe("brick");
});

test("a Worker standing in a node delegates on into the next one, on that node's program; the hop is marked", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-b", "sess-b", "build");
	const { delegation } = await land(f, "slot-v", "sess-v", "review", "sess-b");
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

test("a delegate { node } accepted before a reload still lands in its node: the node rides the launch, and the reloaded Workers' loop takes it in with its handoff, once; a refused launch leaves no handoff behind", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, stages as never, props(OWNER));
	await land(f, "slot-r", "sess-r", "research");
	const delegation = await f.actions.delegating(props("sess-r"), { role: "background", node: "build", handoff: { name: "findings", text: "focus.ts" } });
	const workflow = f.actions.carry(delegation);
	expect(workflow).toEqual({ owner: OWNER, node: "build", from: "research", handoff: "hd-handoff-1" });
	const launch = worker("slot-b", undefined, { supervisor: "sess-r", origin: { kind: "session", sessionId: "sess-r" }, recipe: { workspace: { mode: "conversation" }, workflow } });
	f.entries.push(launch);
	const moved = f.moves.length;

	const reloaded = f.restart();
	f.entries.splice(f.entries.indexOf(launch), 1, { ...launch, sessionId: "sess-b" });
	await reloaded.settle(f.tend);
	expect(f.moves.slice(moved)).toEqual([{ id: "sess-b", to: nodeStationId(OWNER, "build") }]);
	expect(f.mail.some((each) => each.id === "sess-b" && each.body.includes("focus.ts"))).toBe(true);
	expect(f.shape("a1")?.color).toBe("green");
	await Promise.all([reloaded.landed(f.tend, { slot: "slot-b", sessionId: "sess-b" }), reloaded.settle(f.tend)]);
	await reloaded.leave.run(f.tend, { outcome: "wired" } as never, props("sess-b"));
	await reloaded.settle(f.tend);
	expect(f.moves.slice(moved)).toEqual([{ id: "sess-b", to: nodeStationId(OWNER, "build") }, { id: "sess-b", to: "workers" }]);

	const refused = reloaded.carry(await reloaded.delegating(props("sess-r"), { role: "background", node: "build", handoff: { name: "findings", text: "never" } }));
	const store = handoffStore(f.records.handoffs(OWNER));
	expect(store.read(refused.handoff!)).not.toBeNull();
	reloaded.discard(refused);
	expect(store.read(refused.handoff!)).toBeNull();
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

const spawning = { ...stages, edges: [{ ...stages.edges[0]!, kind: "spawn" }, stages.edges[1]!] };

test("next on a spawn arrow starts a background sub-Worker of the orchestrator in the target node, on its program, carrying the handoff; the caller stays in its node, open and green, and is told to end its turn", async () => {
	const f = fixture();
	await f.actions.defineWorkflow.run(f.tend, spawning as never, props(OWNER));
	expect(f.shape("a1")).toMatchObject({ text: "spawn" });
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
	expect(f.shape("b1")).toMatchObject({ color: "green", link: { session: "sess-r" } });

	f.entries.splice(f.entries.indexOf(spawned), 1, { ...spawned, sessionId: "sess-b" });
	await f.actions.landed(f.tend, { slot: "slot-spawned-1", sessionId: "sess-b" });
	expect(f.moves.slice(moved)).toEqual([{ id: "sess-b", to: nodeStationId(OWNER, "build") }]);
	expect(f.mail.some((each) => each.id === "sess-b" && each.body.includes("focus.ts") && each.tags?.[0] === "handoff")).toBe(true);
	expect(f.shape("a1")).toMatchObject({ color: "green", text: "spawn" });
	expect(f.shape("b2")).toMatchObject({ color: "accent", link: { session: "sess-b" } });

	const withoutResearch = { ...spawning, nodes: stages.nodes.slice(1), edges: [stages.edges[1]] };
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
	expect((await f.record()).edges).toEqual([{ from: "research", to: "build", shape: "a1", kind: "move", taken: [] }]);

	const newer = join(f.records.root, "sess-newer.json");
	writeFileSync(newer, JSON.stringify({ version: 4, workflow: { owner: "sess-newer", tasks: [] } }));
	expect((await f.records.all()).map((record) => record.owner)).toEqual([OWNER]);
	expect(existsSync(newer)).toBe(true);
	await expect(f.records.read("sess-newer")).rejects.toThrow("newer Tend");
});
