import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local, type ActionProps, type BoardOp, type ContextLoadInput, type ContextLoadReceipt, type Tend } from "tend";
import { zellij } from "tend/terminals";

import type { Ask } from "./asks";
import { asksRecord } from "./asks-record";
import { readDraft } from "./context-replacement";
import { devboxPi } from "./devbox-agent";
import { requests } from "./requests";
import { createWorkerDelegation } from "./worker-delegation";
import type { RosterEntry } from "./worker-roster";
import { workflowActions } from "./workflow-actions";
import { arrowShapeId, type BoardShape } from "./workflow-board";
import { nodeContextId, workflowRecords } from "./workflow-record";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-workflow-actions-")); temps.push(path); return path; };

const OWNER = "sess-owner";
const SUB = "sess-sub";
const box = (id: string, text: string | undefined, over: Partial<BoardShape> = {}): BoardShape => ({ id, kind: "rect", x: 0, y: 0, w: 120, h: 48, ...(text === undefined ? {} : { text }), ...over } as BoardShape);
const arrow = (id: string, from: string, to: string): BoardShape => ({ id, kind: "arrow", from, to, text: "then" });

/** The daemon's verbs as this slice reaches them: a board that applies what is patched, a transcript, and counted activations and loads. */
const fakeTend = (shapes: BoardShape[]) => {
	const calls: { verb: string; input: unknown }[] = [];
	const patches: BoardOp[][] = [];
	const loads: ContextLoadInput[] = [];
	const activations: unknown[] = [];
	const releases: string[] = [];
	const apply = (op: BoardOp) => {
		if (op.op === "add") shapes.push(op.shape);
		if (op.op === "set") shapes.splice(0, shapes.length, ...shapes.map((shape) => (shape.id === op.id ? ({ ...shape, ...op.fields } as BoardShape) : shape)));
		if (op.op === "link") shapes.splice(0, shapes.length, ...shapes.map((shape) => (shape.id === op.id ? { ...shape, link: { session: op.session } } : shape)));
		if (op.op === "unlink") shapes.splice(0, shapes.length, ...shapes.map((shape) => { if (shape.id !== op.id) return shape; const { link: _, ...rest } = shape; return rest as BoardShape; }));
	};
	const receipt: ContextLoadReceipt = { requestId: "", contextId: "review", sourceDigest: "x".repeat(64), destinationName: "review", activation: { machine: "local", fingerprint: "fp-9", revision: 3 }, viewStatus: "built" };
	const tend = {
		board: {
			read: async (input: { session: string; board: string }) => ({ boards: { [input.board]: { revision: patches.length, shapes: [...shapes] } }, owner: { session: input.session } }),
			patch: async (input: { ops: BoardOp[] }) => { patches.push(input.ops); for (const op of input.ops) apply(op); return {}; },
		},
		sessions: {
			configure: async (input: unknown) => { calls.push({ verb: "configure", input }); },
			spawn: async (input: unknown) => { calls.push({ verb: "spawn", input }); return { id: "sess-landed" }; },
			draw: async () => {},
			move: async (id: string, contextId: string) => { calls.push({ verb: "move", input: { id, contextId } }); },
			archive: async (id: string) => { calls.push({ verb: "archive", input: { id } }); },
			transcript: async () => ({ items: [], model: { provider: "anthropic", id: "claude-opus-5", name: "Opus 5" }, thinkingLevel: "medium", revision: 3 }),
		},
		contexts: {
			host: async (input: unknown) => { activations.push(input); return { contextId: (input as { expectedContextId: string }).expectedContextId, fingerprint: `fp-${activations.length}`, revision: activations.length }; },
			load: async (input: ContextLoadInput) => { loads.push(input); return { ...receipt, requestId: input.requestId }; },
			release: async (input: { contextId: string }) => { releases.push(input.contextId); },
		},
	} as unknown as Tend<unknown, unknown>;
	return { tend, calls, patches, loads, activations, releases, shapes, receipt };
};

const session = (id: string, revision = 5) => ({ id, machine: "local", displayName: id, alive: true, conversation: { program: "devbox-pi", status: "running" as const, revision, epoch: 1, pendingRequests: 0 } });
const home = (...ids: string[]): ActionProps => ({ machine: "local", id: "workers", title: "Workers", sessions: ids.map((id) => session(id)), caller: { kind: "agent", sessionId: OWNER } });
const you: ActionProps = { ...home(OWNER), caller: { kind: "user" } };

const rosterOf = (entries: RosterEntry[]) => ({ entries: async () => entries });
const subWorker = (over: Partial<RosterEntry> = {}): RosterEntry => ({ slot: "slot-sub", role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER, root: "slot-owner", goal: "help", sessionId: SUB, ...over });

const fixture = (shapes: BoardShape[], entries: RosterEntry[] = [subWorker()]) => {
	const state = temp();
	const environment = { XDG_STATE_HOME: state };
	const records = workflowRecords({ root: join(state, "workflows"), now: () => "2026-09-17T10:00:00.000Z" });
	const asks = asksRecord({ path: join(state, "asks.json") });
	const faked = fakeTend(shapes);
	let askNumber = 0;
	/** Another instance over the same state: what a restarted Workers reads. */
	const restarted = () => workflowActions<unknown, unknown>({
		home: "workers", machine: local({ terminal: zellij(), agent: devboxPi() }), resolveModel: (route) => route, roster: rosterOf(entries), asks, records, askIdFor: () => `ask:${++askNumber}`, environment,
	});
	const actions = restarted();
	const inbox = requests("workers", { root: join(state, "tend", "requests") });
	return { ...faked, records, asks, actions, restarted, inbox, state };
};

const twoStages = (): BoardShape[] => [box("b1", "Research"), box("b2", "Build"), box("b3", undefined), arrow("a1", "b1", "b2"), arrow("a2", "b2", "b1"), { id: "t1", kind: "text", x: 0, y: 0, text: "Plan" }];
const defined = (over: Partial<{ research: object; build: object }> = {}) => ({
	board: "plan",
	nodes: [
		{ id: "research", shape: "b1", prompt: "Read the code and name the seams.", model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high", ...over.research },
		{ id: "build", shape: "b2", prompt: "Build what the research named.", ...over.build },
	],
});

test("define writes one tree per box that passes the draft fence, titles from the boxes' labels, edges from the arrows, colours the nodes muted; re-define rewrites changed trees, releases a replaced shape, releases and removes a dropped node that was hosted, and refuses removing an occupied node", async () => {
	const f = fixture(twoStages());
	await expect(f.actions.define.run(f.tend, defined() as never, you)).rejects.toThrow("only a session defines");
	await expect(f.actions.define.run(f.tend, { board: "plan", nodes: [] } as never, home(OWNER))).rejects.toThrow("1–12 nodes");
	await expect(f.actions.define.run(f.tend, { board: "plan", nodes: [{ id: "Bad_Id", shape: "b1", prompt: "x" }] } as never, home(OWNER))).rejects.toThrow("not a node id");
	await expect(f.actions.define.run(f.tend, { board: "plan", nodes: [{ id: "a", shape: "b3", prompt: "x" }] } as never, home(OWNER))).rejects.toThrow("has no label");
	await expect(f.actions.define.run(f.tend, { board: "plan", nodes: [{ id: "a", shape: "t1", prompt: "x" }] } as never, home(OWNER))).rejects.toThrow("is not a box");
	await expect(f.actions.define.run(f.tend, { board: "plan", nodes: [{ id: "a", shape: "b1", prompt: "x" }, { id: "b", shape: "b1", prompt: "y" }] } as never, home(OWNER))).rejects.toThrow("named by two nodes");

	const first = (await f.actions.define.run(f.tend, defined() as never, home(OWNER))) as { nodes: { id: string; title: string; contextId: string; running: boolean; written: boolean }[]; edges: unknown[]; next: string };
	expect(first.nodes).toEqual([
		{ id: "research", title: "Research", contextId: nodeContextId(OWNER, "research"), running: false, written: true },
		{ id: "build", title: "Build", contextId: nodeContextId(OWNER, "build"), running: false, written: true },
	]);
	expect(first.edges).toEqual([{ from: "research", to: "build" }, { from: "build", to: "research" }]);
	expect(first.next).toContain("lock {}");
	const record = (await f.records.read(OWNER))!;
	expect(record.board).toBe("plan");
	expect(record.nodes[0]).toMatchObject({ title: "Research", shape: "b1", model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high", activated: null, occupants: [], passed: [] });
	expect(record.edges).toEqual([
		{ from: "research", to: "build", shape: "a1", drawn: "board", taken: [] },
		{ from: "build", to: "research", shape: "a2", drawn: "board", taken: [] },
	]);
	for (const node of record.nodes) {
		const draft = await readDraft(node.directory);
		expect(draft.sourceDigest).toBe(node.digest);
		expect(draft.manifest.files.map((file) => file.path)).toEqual(["lib/node-machine.ts", "lib/workflow-node.ts", "node.json", "tend.context.ts", "tend.view.tsx"]);
		const nodeFile = JSON.parse(readFileSync(join(node.directory, "node.json"), "utf8"));
		expect(nodeFile).toMatchObject({ id: node.id, contextId: node.contextId, title: node.title, owner: OWNER, home: "workers", owned: true, inbox: join(f.state, "tend", "requests", "workers"), record: f.records.path(OWNER) });
		expect(Object.keys(nodeFile.siblings)).toEqual(["research", "build"]);
	}
	expect(f.patches).toEqual([[{ op: "set", id: "b1", fields: { color: "muted" } }, { op: "set", id: "b2", fields: { color: "muted" } }]]);
	expect(f.shapes.find((shape) => shape.id === "b1")).toMatchObject({ text: "Research", color: "muted" });

	/* The same definition again writes nothing and draws nothing. */
	const again = (await f.actions.define.run(f.tend, defined() as never, home(OWNER))) as { nodes: { written: boolean }[] };
	expect(again.nodes.map((node) => node.written)).toEqual([false, false]);
	expect(f.patches).toHaveLength(1);

	/* Research moves to a new box with actions: its tree is rewritten (build's too — the siblings changed), the old box is released. */
	f.shapes.push(box("b4", "Research again"));
	const moved = (await f.actions.define.run(f.tend, defined({ research: { shape: "b4", actions: "export default {\n\tgrepSeams: { description: \"x\", input: {}, run: () => ({}) },\n};\n" } }) as never, home(OWNER))) as { nodes: { title: string; written: boolean }[]; edges: unknown[] };
	expect(moved.nodes.map((node) => [node.title, node.written])).toEqual([["Research again", true], ["Build", true]]);
	expect(moved.edges).toEqual([]);
	const research = (await f.records.read(OWNER))!.nodes[0]!;
	expect(research.actions).toEqual(["grepSeams"]);
	expect(existsSync(join(research.directory, "actions.ts"))).toBe(true);
	expect(f.patches[1]).toEqual([{ op: "set", id: "b1", fields: { color: "ink" } }, { op: "set", id: "b4", fields: { color: "muted" } }]);

	/* An occupied node cannot be dropped from the list. */
	await f.records.update(OWNER, (held) => ({ ...held, nodes: held.nodes.map((node) => (node.id === "build" ? { ...node, occupants: [SUB] } : node)) }));
	await expect(f.actions.define.run(f.tend, { board: "plan", nodes: [defined().nodes[0]] } as never, home(OWNER))).rejects.toThrow('Node "build" has 1 session(s) standing in it (sess-sub); leave them first.');
	expect(existsSync((await f.records.read(OWNER))!.nodes[1]!.directory)).toBe(true);

	/* Emptied and hosted, the dropped node's context is released with its tree; one never locked has nothing to release. */
	const buildDirectory = (await f.records.read(OWNER))!.nodes[1]!.directory;
	await f.records.update(OWNER, (held) => ({ ...held, nodes: held.nodes.map((node) => (node.id === "build" ? { ...node, occupants: [], activated: { fingerprint: "fp-b", digest: node.digest, revision: 1 } } : node)) }));
	const dropped = (await f.actions.define.run(f.tend, { board: "plan", nodes: [defined({ research: { shape: "b4" } }).nodes[0]] } as never, home(OWNER))) as { removed: string[] };
	expect(dropped.removed).toEqual(["build"]);
	expect(f.releases).toEqual([nodeContextId(OWNER, "build")]);
	expect(existsSync(buildDirectory)).toBe(false);
	f.shapes.push(box("b6", "Test"));
	await f.actions.define.run(f.tend, { board: "plan", nodes: [defined({ research: { shape: "b4" } }).nodes[0], { id: "test", shape: "b6", prompt: "Test it." }] } as never, home(OWNER));
	await f.actions.define.run(f.tend, { board: "plan", nodes: [defined({ research: { shape: "b4" } }).nodes[0]] } as never, home(OWNER));
	expect(f.releases).toEqual([nodeContextId(OWNER, "build")]);
});

test("lock activates through contexts.host with the owner and the declared id, once per tree: the same lock again activates nothing, a rewritten tree is activated again, and enter before lock says so", async () => {
	const f = fixture(twoStages());
	await expect(f.actions.lock.run(f.tend, {} as never, home(OWNER))).rejects.toThrow("call define");
	await f.actions.define.run(f.tend, defined() as never, home(OWNER));
	await expect(f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER))).rejects.toThrow('Node "research" is not running: call lock {}.');
	await expect(f.actions.delegating(f.tend, home(OWNER), { role: "background", node: "research" })).rejects.toThrow("call lock {}");

	const locked = await f.actions.lock.run(f.tend, {} as never, home(OWNER));
	expect(locked).toEqual({ activated: ["research", "build"], running: ["research", "build"] });
	const record = (await f.records.read(OWNER))!;
	expect(f.activations).toEqual(record.nodes.map((node) => ({ directory: node.directory, owner: { session: OWNER, contextId: "workers" }, expectedContextId: node.contextId })));
	expect(record.nodes.map((node) => node.activated)).toEqual([
		{ fingerprint: "fp-1", digest: record.nodes[0]!.digest, revision: 1 },
		{ fingerprint: "fp-2", digest: record.nodes[1]!.digest, revision: 2 },
	]);

	expect(await f.actions.lock.run(f.tend, {} as never, home(OWNER))).toEqual({ activated: [], running: ["research", "build"] });
	expect(f.activations).toHaveLength(2);

	await f.actions.define.run(f.tend, defined({ build: { prompt: "Build it, then test it." } }) as never, home(OWNER));
	expect(await f.actions.lock.run(f.tend, {} as never, home(OWNER))).toEqual({ activated: ["research", "build"], running: ["research", "build"] });
	expect(f.activations).toHaveLength(4);

	/* One node that will not build is named, the others stand, and lock is called again. */
	await f.actions.define.run(f.tend, defined({ build: { prompt: "Build it, then test it, then ship." } }) as never, home(OWNER));
	const host = (f.tend as unknown as { contexts: { host: (input: { expectedContextId: string }) => Promise<unknown> } }).contexts.host;
	(f.tend as unknown as { contexts: { host: unknown } }).contexts.host = async (input: { expectedContextId: string }) => {
		if (input.expectedContextId.endsWith("-build")) throw new Error("node.json is not valid");
		return host(input);
	};
	await expect(f.actions.lock.run(f.tend, {} as never, home(OWNER))).rejects.toThrow("These nodes did not build — build: node.json is not valid. Fix them with define and call lock {} again.");
	const after = (await f.records.read(OWNER))!;
	expect(after.nodes[0]!.activated?.digest).toBe(after.nodes[0]!.digest);
	expect(after.nodes[1]!.activated?.digest).not.toBe(after.nodes[1]!.digest);
});

test("enter records what the session wore and its revision, wears the node's model, moves, links the box accent, and answers the prompt, model and catalogue; a sub-worker enters only when rostered under the caller", async () => {
	const f = fixture(twoStages());
	await f.actions.define.run(f.tend, defined() as never, home(OWNER, SUB));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER, SUB));
	f.patches.splice(0);

	const answered = await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER, SUB));
	expect(answered).toEqual({
		node: "research", title: "Research", contextId: nodeContextId(OWNER, "research"), prompt: "Read the code and name the seams.",
		model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high", catalogue: ["next", "leave", "report", "delegate", "requestTunnel", "releaseTunnel"],
	});
	expect(f.calls).toEqual([
		{ verb: "configure", input: { id: OWNER, model: { provider: "litellm", modelId: "openai/us/gpt-5.6-sol" } } },
		{ verb: "configure", input: { id: OWNER, thinkingLevel: "high" } },
		{ verb: "move", input: { id: OWNER, contextId: nodeContextId(OWNER, "research") } },
	]);
	const research = (await f.records.read(OWNER))!.nodes[0]!;
	expect(research.occupants).toEqual([OWNER]);
	expect(research.passed).toEqual([{ session: OWNER, model: "anthropic/claude-opus-5", thinkingLevel: "medium", enteredAt: "2026-09-17T10:00:00.000Z", messageRevisionAt: { entered: 5 } }]);
	expect(f.patches).toEqual([[{ op: "set", id: "b1", fields: { color: "accent" } }, { op: "link", id: "b1", session: OWNER }]]);

	await expect(f.actions.enter.run(f.tend, { node: "build" } as never, { ...home(SUB), caller: { kind: "agent", sessionId: OWNER } })).rejects.toThrow("not in Workers; leave your node first");
	await expect(f.actions.enter.run(f.tend, { node: "build", session: "sess-stranger" } as never, home(OWNER, SUB))).rejects.toThrow("enter moves you, or a background sub-worker you delegated");
	await expect(f.actions.enter.run(f.tend, { node: "build", session: SUB } as never, home(OWNER))).rejects.toThrow("is not in Workers to be moved");
	await expect(f.actions.enter.run(f.tend, { node: "review" } as never, home(OWNER, SUB))).rejects.toThrow('No node "review" in your workflow; the nodes are research, build.');
	f.calls.splice(0);
	const sub = (await f.actions.enter.run(f.tend, { node: "build", session: SUB } as never, home(OWNER, SUB))) as { model: string | null; thinkingLevel: string | null };
	expect(sub).toMatchObject({ model: "anthropic/claude-opus-5", thinkingLevel: "medium" });
	expect(f.calls).toEqual([{ verb: "move", input: { id: SUB, contextId: nodeContextId(OWNER, "build") } }]);
	expect((await f.records.read(OWNER))!.nodes[1]!.occupants).toEqual([SUB]);

	/* A move the daemon refuses puts the model back and the record stays. */
	const move = f.tend.sessions.move;
	f.tend.sessions.move = async () => { throw new Error("a conversation moves only between contexts declaring the same machine"); };
	await f.records.update(OWNER, (held) => ({ ...held, nodes: held.nodes.map((node) => ({ ...node, occupants: [], passed: [] })) }));
	f.calls.splice(0);
	await expect(f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER, SUB))).rejects.toThrow("same machine");
	expect(f.calls.map((call) => call.verb)).toEqual(["configure", "configure", "configure", "configure"]);
	expect(f.calls[2]).toEqual({ verb: "configure", input: { id: OWNER, model: { provider: "anthropic", modelId: "claude-opus-5" } } });
	expect((await f.records.read(OWNER))!.nodes[0]!.passed).toEqual([]);
	f.tend.sessions.move = move;
});

test("the inbox's traversed and left lines: passed closes and opens with the restore the kit carried, a board arrow taken turns green, a pair nobody drew gets one amber arrow — ever — and a node left with an outcome turns green, a failed one brick", async () => {
	const f = fixture([...twoStages(), box("b5", "Review")]);
	await f.actions.define.run(f.tend, { ...defined(), nodes: [...defined().nodes, { id: "review", shape: "b5", prompt: "Review the build." }] } as never, home(OWNER));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER));
	await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER));
	f.patches.splice(0);

	const line = (kind: string, input: unknown, id: string) => f.inbox.open(kind, input, { id, from: nodeContextId(OWNER, "research") });
	line("traversed", { owner: OWNER, from: "research", to: "build", session: OWNER, at: "2026-09-17T10:05:00.000Z", restore: { model: "anthropic/claude-opus-5", thinkingLevel: "medium" }, revision: 8 }, "line-1");
	expect(await f.actions.settleInbox(f.tend, f.inbox)).toBe(1);
	expect(f.inbox.opened("traversed")).toEqual([]);
	let record = (await f.records.read(OWNER))!;
	expect(record.nodes[0]!.occupants).toEqual([]);
	expect(record.nodes[0]!.passed[0]).toMatchObject({ leftAt: "2026-09-17T10:05:00.000Z", messageRevisionAt: { entered: 5, left: 8 } });
	expect(record.nodes[1]!.occupants).toEqual([OWNER]);
	expect(record.nodes[1]!.passed).toEqual([{ session: OWNER, model: "anthropic/claude-opus-5", thinkingLevel: "medium", enteredAt: "2026-09-17T10:05:00.000Z", messageRevisionAt: { entered: 8 } }]);
	expect(record.edges[0]).toEqual({ from: "research", to: "build", shape: "a1", drawn: "board", taken: [{ session: OWNER, at: "2026-09-17T10:05:00.000Z" }] });
	expect(f.patches).toEqual([[
		{ op: "set", id: "b1", fields: { color: "green" } },
		{ op: "unlink", id: "b1" },
		{ op: "set", id: "b2", fields: { color: "accent" } },
		{ op: "link", id: "b2", session: OWNER },
		{ op: "set", id: "a1", fields: { color: "green" } },
	]]);
	expect(f.shapes.find((shape) => shape.id === "a1")).toMatchObject({ text: "then", color: "green" });
	f.patches.splice(0);

	/* build → review: nobody drew it, so Workers does — once. */
	line("traversed", { owner: OWNER, from: "build", to: "review", session: OWNER, at: "2026-09-17T10:06:00.000Z", restore: { model: "anthropic/claude-opus-5", thinkingLevel: "medium" } }, "line-2");
	await f.actions.settleInbox(f.tend, f.inbox);
	record = (await f.records.read(OWNER))!;
	const drawn = arrowShapeId(record, "build", "review");
	expect(record.edges[2]).toEqual({ from: "build", to: "review", shape: drawn, drawn: "workers", text: "went", taken: [{ session: OWNER, at: "2026-09-17T10:06:00.000Z" }] });
	expect(f.patches[0]).toContainEqual({ op: "add", shape: { id: drawn, kind: "arrow", from: "b2", to: "b5", route: "auto", text: "went", color: "amber" } });
	line("traversed", { owner: OWNER, from: "review", to: "build", session: OWNER, at: "t", restore: {} }, "line-3");
	line("traversed", { owner: OWNER, from: "build", to: "review", session: OWNER, at: "t2", restore: {} }, "line-4");
	await f.actions.settleInbox(f.tend, f.inbox);
	record = (await f.records.read(OWNER))!;
	expect(record.edges.filter((edge) => edge.from === "build" && edge.to === "review")).toHaveLength(1);
	expect(record.edges.find((edge) => edge.from === "build" && edge.to === "review")!.taken).toHaveLength(2);
	expect(f.shapes.filter((shape) => shape.kind === "arrow")).toHaveLength(4);
	f.patches.splice(0);

	line("left", { owner: OWNER, node: "review", session: OWNER, outcome: "failed: tests red", at: "2026-09-17T10:09:00.000Z", revision: 11 }, "line-5");
	line("left", { owner: "nobody", node: "review", session: OWNER, at: "t" }, "line-6");
	expect(await f.actions.settleInbox(f.tend, f.inbox)).toBe(2);
	record = (await f.records.read(OWNER))!;
	expect(record.nodes[2]!.occupants).toEqual([]);
	expect(record.nodes[2]!.passed.at(-1)).toMatchObject({ leftAt: "2026-09-17T10:09:00.000Z", outcome: "failed: tests red", messageRevisionAt: { left: 11 } });
	expect(f.patches).toEqual([[{ op: "set", id: "b5", fields: { color: "brick" } }, { op: "unlink", id: "b5" }]]);
	expect(f.shapes.find((shape) => shape.id === "b2")).toMatchObject({ color: "green" });
	expect(f.shapes.find((shape) => shape.id === "b1")).toMatchObject({ text: "Research", x: 0, w: 120 });
});

test("promote copies the tree with contextId ← name and owned: false behind a confirm ask about the node's context; landPromotion refuses an open ask, a refusal and a changed tree, then loads a create with the exact input, moves the sessions, drops the node and turns its box green", async () => {
	const f = fixture(twoStages());
	await f.actions.define.run(f.tend, defined() as never, home(OWNER, SUB));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER, SUB));
	await f.actions.enter.run(f.tend, { node: "build", session: SUB } as never, home(OWNER, SUB));
	f.calls.splice(0);
	f.patches.splice(0);

	await expect(f.actions.promote.run(f.tend, { node: "build", name: "Review PRs", summary: "x" } as never, home(OWNER))).rejects.toThrow("is not a context name");
	await expect(f.actions.promote.run(f.tend, { node: "nope", name: "review", summary: "x" } as never, home(OWNER))).rejects.toThrow('No node "nope"');
	const staged = (await f.actions.promote.run(f.tend, { node: "build", name: "review", summary: "Builds anything the research named." } as never, home(OWNER))) as { askId: string; files: number; digest: string; next: string };
	expect(staged).toMatchObject({ askId: "ask:1", node: "build", name: "review", files: 5 });
	const ask = f.asks.find("ask:1") as Ask;
	expect(ask).toMatchObject({ from: { kind: "session", id: OWNER }, to: { kind: "you" }, about: { kind: "context", id: nodeContextId(OWNER, "build") }, kind: "confirm", answer: null });
	expect(ask.question).toContain('Promote node "Build" to a permanent context "review"? Builds anything the research named.');
	expect(ask.question).toContain("its 1 session(s) move with it");
	const build = (await f.records.read(OWNER))!.nodes[1]!;
	expect(build.promotion).toMatchObject({ askId: "ask:1", name: "review", directory: join(f.records.trees(OWNER), "build-promoted") });
	const copy = JSON.parse(readFileSync(join(build.promotion!.directory, "node.json"), "utf8"));
	expect(copy).toMatchObject({ id: "build", contextId: "review", owned: false, title: "Build" });
	expect((await readDraft(build.promotion!.directory)).sourceDigest).toBe(build.promotion!.sourceDigest);

	await expect(f.actions.landPromotion.run(f.tend, { askId: "ask:1" } as never, home(OWNER))).rejects.toThrow("still open");
	await expect(f.actions.landPromotion.run(f.tend, { askId: "ask:9" } as never, home(OWNER))).rejects.toThrow("No promotion of yours");
	expect(f.loads).toEqual([]);
	writeFileSync(join(build.promotion!.directory, "node.json"), "{}\n");
	f.asks.settle("ask:1", { by: { kind: "you" }, value: null, confirmed: true });
	await expect(f.actions.landPromotion.run(f.tend, { askId: "ask:1" } as never, home(OWNER))).rejects.toThrow("changed since Brian saw it");
	writeFileSync(join(build.promotion!.directory, "node.json"), `${JSON.stringify(copy, null, "\t")}\n`);
	const landed = (await f.actions.landPromotion.run(f.tend, { askId: "ask:1" } as never, home(OWNER))) as ContextLoadReceipt & { moved: string[]; released: boolean };
	expect(landed).toEqual({ ...f.receipt, requestId: "promote-1", moved: [SUB], released: true });
	expect(f.releases).toEqual([nodeContextId(OWNER, "build")]);
	expect(f.loads).toEqual([{
		requestId: "promote-1",
		source: { machine: "local", directory: build.promotion!.directory, expectedManifest: build.promotion!.manifest },
		destinationName: "review",
		operation: { kind: "create" },
	}]);
	expect(f.calls).toEqual([{ verb: "move", input: { id: SUB, contextId: "review" } }]);
	const after = (await f.records.read(OWNER))!;
	expect(after.nodes.map((node) => node.id)).toEqual(["research"]);
	expect(after.edges).toEqual([]);
	expect(f.patches[0]).toEqual([{ op: "unlink", id: "b2" }, { op: "set", id: "b2", fields: { color: "green" } }]);
	expect(f.shapes.find((shape) => shape.id === "b2")).toMatchObject({ color: "green" });
	expect(f.shapes.find((shape) => shape.id === "b2")?.link).toBeUndefined();

	const second = (await f.actions.promote.run(f.tend, { node: "research", name: "research", summary: "Again." } as never, home(OWNER))) as { askId: string };
	f.asks.settle(second.askId, { by: { kind: "you" }, value: null, confirmed: false });
	await expect(f.actions.landPromotion.run(f.tend, { askId: second.askId } as never, home(OWNER))).rejects.toThrow('Brian refused promoting node "research"');
	expect(f.loads).toHaveLength(1);

	/* A release the daemon refuses lands the promotion all the same and says the copy stands. */
	const third = (await f.actions.promote.run(f.tend, { node: "research", name: "research", summary: "Once more." } as never, home(OWNER))) as { askId: string };
	f.asks.settle(third.askId, { by: { kind: "you" }, value: null, confirmed: true });
	(f.tend as unknown as { contexts: { release: unknown } }).contexts.release = async () => { throw new Error('The session-owned context "x" cannot be released: its owner "sess-owner" is not in "workers".'); };
	const stood = (await f.actions.landPromotion.run(f.tend, { askId: third.askId } as never, home(OWNER))) as { released: boolean; standing?: string };
	expect(stood.released).toBe(false);
	expect(stood.standing).toBe(`The owned copy "${nodeContextId(OWNER, "research")}" still stands: The session-owned context "x" cannot be released: its owner "sess-owner" is not in "workers".`);
	expect((await f.records.read(OWNER))!.nodes).toEqual([]);
});

test("Brian's press on the node panel promotes too: the input names the Worker, which must stand in Workers; the ask is from that Worker, as when it calls itself", async () => {
	const f = fixture(twoStages());
	await f.actions.define.run(f.tend, defined() as never, home(OWNER, SUB));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER, SUB));
	await expect(f.actions.promote.run(f.tend, { node: "build", name: "review", summary: "x" } as never, you)).rejects.toThrow("names its Worker");
	await expect(f.actions.promote.run(f.tend, { node: "build", name: "review", summary: "x", session: "sess-stranger" } as never, you)).rejects.toThrow("is not in Workers");
	const staged = (await f.actions.promote.run(f.tend, { node: "build", name: "review", summary: "Builds anything.", session: OWNER } as never, you)) as { askId: string };
	expect(staged).toMatchObject({ askId: "ask:1", node: "build", name: "review" });
	expect(f.asks.find("ask:1")).toMatchObject({ from: { kind: "session", id: OWNER }, to: { kind: "you" }, kind: "confirm", answer: null });
	expect((await f.records.read(OWNER))!.nodes[1]!.promotion).toMatchObject({ askId: "ask:1", name: "review" });
});

test("delegate into a node refuses frontline, needs a running node, and from inside a node draws the spawned arrow once; a landed Worker is entered on the tick its session is here; dismiss of a session standing in a node goes home, is recorded, then archives", async () => {
	const entries: RosterEntry[] = [subWorker()];
	const f = fixture(twoStages(), entries);
	await expect(f.actions.delegating(f.tend, home(OWNER), { role: "frontline", node: "research" })).rejects.toThrow("Everything sent into a node is background");
	expect(await f.actions.delegating(f.tend, home(OWNER), { role: "frontline" })).toEqual({});
	expect(await f.actions.delegating(f.tend, you, { role: "background" })).toEqual({});
	await f.actions.define.run(f.tend, defined() as never, home(OWNER, SUB));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER, SUB));
	expect(await f.actions.delegating(f.tend, home(OWNER), { role: "background", node: "build" })).toEqual({ node: "build" });
	expect((await f.records.read(OWNER))!.edges).toHaveLength(2);

	/* The owner stands in research and delegates into build: the pair has a board arrow, so nothing is added; into itself, nothing either. */
	await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER, SUB));
	const inResearch: ActionProps = { ...home(), id: nodeContextId(OWNER, "research"), sessions: [session(OWNER)], caller: { kind: "agent", sessionId: OWNER } };
	expect(await f.actions.delegating(f.tend, inResearch, { role: "background", node: "build" })).toEqual({ node: "build" });
	expect((await f.records.read(OWNER))!.edges).toHaveLength(2);
	f.shapes.push(box("b5", "Review"));
	await f.records.update(OWNER, (held) => ({ ...held, nodes: [...held.nodes, { ...held.nodes[1]!, id: "review", contextId: nodeContextId(OWNER, "review"), shape: "b5", title: "Review", occupants: [], passed: [] }] }));
	f.patches.splice(0);
	expect(await f.actions.delegating(f.tend, inResearch, { role: "background", node: "review" })).toEqual({ node: "review" });
	expect(await f.actions.delegating(f.tend, inResearch, { role: "background", node: "review" })).toEqual({ node: "review" });
	const record = (await f.records.read(OWNER))!;
	expect(record.edges.filter((edge) => edge.from === "research" && edge.to === "review")).toEqual([{ from: "research", to: "review", shape: arrowShapeId(record, "research", "review"), drawn: "workers", text: "spawned", taken: [] }]);
	expect(f.patches.flat().filter((op) => op.op === "add")).toHaveLength(1);

	/* The launched sub-worker's recipe names the node: the tick it is here, it is entered — once. */
	entries.push({ slot: "slot-new", role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER, root: "slot-owner", goal: "review it", sessionId: "sess-new", recipe: { workspace: { mode: "isolated", repository: "monorepo", branch: "main" }, node: "review" } });
	expect(await f.actions.land(f.tend, home(OWNER, SUB), entries)).toEqual([]);
	f.calls.splice(0);
	expect(await f.actions.land(f.tend, home(OWNER, SUB, "sess-new"), entries)).toEqual(["sess-new"]);
	expect(f.calls.filter((call) => call.verb === "move")).toEqual([{ verb: "move", input: { id: "sess-new", contextId: nodeContextId(OWNER, "review") } }]);
	expect(await f.actions.land(f.tend, home(OWNER, SUB, "sess-new"), entries)).toEqual([]);
	expect((await f.records.read(OWNER))!.nodes[2]!.occupants).toEqual(["sess-new"]);

	/* Dismissing it: home first, the stay closed as dismissed, then the archive. A stranger's dismiss is refused; a session in no node is nobody's here. */
	entries.push({ slot: "slot-other", role: "background", origin: { kind: "session", sessionId: "sess-else" }, supervisor: "sess-else", root: "slot-else", goal: "x", sessionId: "sess-other" });
	expect(await f.actions.dismissStanding(f.tend, home(OWNER), { sessionId: "sess-other" })).toBeNull();
	await expect(f.actions.dismissStanding(f.tend, { ...home(), caller: { kind: "agent", sessionId: "sess-else" } }, { sessionId: "sess-new" })).rejects.toThrow("only its own direct background child");
	f.calls.splice(0);
	expect(await f.actions.dismissStanding(f.tend, home(OWNER), { workerId: "slot-new" })).toEqual({ slot: "slot-new", sessionId: "sess-new", role: "background" });
	expect(f.calls).toEqual([{ verb: "move", input: { id: "sess-new", contextId: "workers" } }, { verb: "archive", input: { id: "sess-new" } }]);
	const review = (await f.records.read(OWNER))!.nodes[2]!;
	expect(review.occupants).toEqual([]);
	expect(review.passed.at(-1)).toMatchObject({ session: "sess-new", outcome: "dismissed", leftAt: "2026-09-17T10:00:00.000Z" });
	expect(await f.actions.dismissStanding(f.tend, home(OWNER), { workerId: "slot-new" })).toBeNull();

	await f.actions.remove(OWNER);
	expect(await f.records.read(OWNER)).toBeNull();
	expect(existsSync(f.records.trees(OWNER))).toBe(false);
});

test("delegate { node } through the controller: the landing hook enters the launched session the moment it lands, before delegate answers and before any tick sees it; the tick's land then has nothing to do; a launch that landed with no hook wired is entered by a restarted instance's land", async () => {
	const entries: RosterEntry[] = [subWorker()];
	const f = fixture([...twoStages(), box("b5", "Review")], entries);
	await f.actions.define.run(f.tend, { ...defined(), nodes: [...defined().nodes, { id: "review", shape: "b5", prompt: "Review the build.", model: "anthropic/claude-opus-5" }] } as never, home(OWNER, SUB));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER, SUB));
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: RosterEntry[]) => { entries: RosterEntry[]; result: unknown }) => { const next = change(entries); entries.splice(0, entries.length, ...next.entries); return next.result; },
		patch: async (slot: string, change: (entry: RosterEntry) => RosterEntry) => { entries.splice(0, entries.length, ...entries.map((entry) => (entry.slot === slot ? change(entry) : entry))); },
	};
	const delegation = createWorkerDelegation({
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: never[]) => { result: unknown }) => change([]).result } as never,
		workspacesFor: () => ({}) as never,
		createSlot: () => "slot-landed",
		now: () => "2026-09-17T10:00:00.000Z",
	});
	const landedByHook: string[][] = [];
	delegation.onLanded(async (_tend, ctx, launched) => { landedByHook.push(await f.actions.landed(f.tend, ctx, launched)); });
	f.calls.splice(0);

	const launched = await delegation.delegate(f.tend as never, { sessions: home(OWNER, SUB).sessions }, { role: "background", goal: "Review it", origin: { kind: "session", sessionId: OWNER }, workspace: { mode: "attached", cwd: "/work/review" }, node: "review" });
	expect(launched).toEqual({ sessionId: "sess-landed", slot: "slot-landed" });
	expect(landedByHook).toEqual([["sess-landed"]]);
	expect(f.calls.map((call) => call.verb)).toEqual(["spawn", "configure", "move"]);
	expect(f.calls[2]).toEqual({ verb: "move", input: { id: "sess-landed", contextId: nodeContextId(OWNER, "review") } });
	const review = (await f.records.read(OWNER))!.nodes[2]!;
	expect(review.occupants).toEqual(["sess-landed"]);
	expect(review.passed).toEqual([{ session: "sess-landed", model: "anthropic/claude-opus-5", thinkingLevel: "medium", enteredAt: "2026-09-17T10:00:00.000Z", messageRevisionAt: { entered: 0 } }]);

	/* The tick's sweep finds it already passed; landed again for the same session is nothing either. */
	f.calls.splice(0);
	expect(await f.actions.land(f.tend, home(OWNER, SUB, "sess-landed"), entries)).toEqual([]);
	expect(await f.actions.landed(f.tend, home(OWNER, SUB), { sessionId: "sess-landed" })).toEqual([]);
	expect(f.calls).toEqual([]);

	/* Landed between spawn and a restart, no hook heard it: the restarted instance's tick enters it once its session is here. */
	entries.push({ slot: "slot-missed", role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER, root: "slot-owner", goal: "build it", sessionId: "sess-missed", launch: { workspace: { mode: "attached", cwd: "/work/build" }, node: "build" } });
	const restarted = f.restarted();
	expect(await restarted.land(f.tend, home(OWNER, SUB), entries)).toEqual([]);
	expect(await restarted.land(f.tend, home(OWNER, SUB, "sess-missed"), entries)).toEqual(["sess-missed"]);
	expect(f.calls.filter((call) => call.verb === "move")).toEqual([{ verb: "move", input: { id: "sess-missed", contextId: nodeContextId(OWNER, "build") } }]);
	expect((await f.records.read(OWNER))!.nodes[1]!.occupants).toEqual(["sess-missed"]);
});
