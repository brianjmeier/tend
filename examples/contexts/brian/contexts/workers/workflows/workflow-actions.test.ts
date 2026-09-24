import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local, type ActionProps, type BoardOp, type StationLoadInput, type StationLoadReceipt, type Tend } from "tend";
import { zellij } from "tend/terminals";

import type { Ask } from "../lib/asks";
import { asksRecord } from "../lib/asks-record";
import { readDraft } from "../replacement/context-replacement";
import { agentInShell } from "../lib/shell-agent";
import { admissionPolicyOf } from "../lib/profile-workers";
import { requestTestKit } from "tend/testing";
import { legacyQueue } from "../lib/legacy-requests";
import { createWorkerDelegation } from "../lib/worker-delegation";
import type { RosterEntry } from "../lib/worker-roster";
import { workflowActions } from "./workflow-actions";
import { arrowShapeId, captionShapeId, frameShapeId, ownerShapeId, type BoardShape } from "./workflow-board";
import { handoffStore } from "./workflow-handoff";
import { createWorkflowProfile } from "../lib/workflow-profile";
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../../example-settings";
import { nodeContextId, workflowRecords } from "./workflow-record";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-workflow-actions-")); temps.push(path); return path; };

const OWNER = "sess-owner";
const SUB = "sess-sub";
const box = (id: string, text: string | undefined, over: Partial<BoardShape> = {}): BoardShape => ({ id, kind: "rect", x: 0, y: 0, w: 120, h: 48, ...(text === undefined ? {} : { text }), ...over } as BoardShape);
const arrow = (id: string, from: string, to: string): BoardShape => ({ id, kind: "arrow", from, to, text: "then" });

/** The daemon's verbs as this slice reaches them: a board that applies what is patched, a transcript, and counted activations and loads. */
const fakeTend = (shapes: BoardShape[], requests: unknown) => {
	const calls: { verb: string; input: unknown }[] = [];
	const patches: BoardOp[][] = [];
	const loads: StationLoadInput[] = [];
	const activations: unknown[] = [];
	const releases: string[] = [];
	const apply = (op: BoardOp) => {
		if (op.op === "add") shapes.push(op.shape);
		if (op.op === "set") shapes.splice(0, shapes.length, ...shapes.map((shape) => (shape.id === op.id ? ({ ...shape, ...op.fields } as BoardShape) : shape)));
		if (op.op === "link") shapes.splice(0, shapes.length, ...shapes.map((shape) => (shape.id === op.id ? { ...shape, link: { session: op.session } } : shape)));
		if (op.op === "unlink") shapes.splice(0, shapes.length, ...shapes.map((shape) => { if (shape.id !== op.id) return shape; const { link: _, ...rest } = shape; return rest as BoardShape; }));
	};
	const receipt: StationLoadReceipt = { requestId: "", contextId: "review", sourceDigest: "x".repeat(64), destinationName: "review", activation: { machine: "local", fingerprint: "fp-9", revision: 3 }, viewStatus: "built" };
	const tend = {
		requests,
		board: {
			read: async (input: { session: string; board: string }) => ({ boards: { [input.board]: { revision: patches.length, shapes: [...shapes] } }, owner: { session: input.session } }),
			patch: async (input: { ops: BoardOp[] }) => { patches.push(input.ops); for (const op of input.ops) apply(op); return {}; },
		},
		sessions: {
			configure: async (input: unknown) => { calls.push({ verb: "configure", input }); },
			spawn: async (input: unknown) => { calls.push({ verb: "spawn", input }); return { id: "sess-landed" }; },
			draw: async () => {},
			move: async (id: string, contextId: string) => { calls.push({ verb: "move", input: { id, contextId } }); },
			send: async (input: unknown) => { calls.push({ verb: "send", input }); },
			archive: async (id: string) => { calls.push({ verb: "archive", input: { id } }); },
			transcript: async () => ({ items: [], program: { settings: [{ id: "model", value: "anthropic/claude-opus-5" }, { id: "effort", value: "medium" }] }, revision: 3 }),
		},
		stations: {
			host: async (input: unknown) => { activations.push(input); return { contextId: (input as { expectedContextId: string }).expectedContextId, fingerprint: `fp-${activations.length}`, revision: activations.length }; },
			load: async (input: StationLoadInput) => { loads.push(input); return { ...receipt, requestId: input.requestId }; },
			release: async (input: { contextId: string }) => { releases.push(input.contextId); },
		},
	} as unknown as Tend<unknown, unknown>;
	return { tend, calls, patches, loads, activations, releases, shapes, receipt };
};

const session = (id: string, revision = 5) => ({ id, machine: "local", displayName: id, alive: true, conversation: { program: "shell-pi", status: "running" as const, revision, epoch: 1, pendingRequests: 0 } });
const home = (...ids: string[]): ActionProps => ({ machine: "local", id: "workers", title: "Workers", sessions: ids.map((id) => session(id)), requests: [], asked: [], caller: { kind: "agent", sessionId: OWNER } });
const you: ActionProps = { ...home(OWNER), caller: { kind: "user" } };

const rosterOf = (entries: RosterEntry[]) => ({ entries: async () => entries });
const subWorker = (over: Partial<RosterEntry> = {}): RosterEntry => ({ slot: "slot-sub", role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER, root: "slot-owner", goal: "help", sessionId: SUB, ...over });

const fixture = (shapes: BoardShape[], entries: RosterEntry[] = [subWorker()]) => {
	const state = temp();
	const records = workflowRecords({ root: join(state, "workflows"), now: () => "2026-09-17T10:00:00.000Z" });
	const asks = asksRecord({ path: join(state, "asks.json") });
	/* The daemon's requests: the nodes open lines to Workers, Workers settles them. */
	const kit = requestTestKit({ contexts: ["workers", nodeContextId(OWNER, "research")] });
	const faked = fakeTend(shapes, kit.handle("workers"));
	let askNumber = 0;
	/** Another instance over the same state: what a restarted Workers reads. */
	const restarted = () => workflowActions<unknown, unknown>({
		home: "workers", machine: local({ terminal: zellij(), agent: agentInShell("nix develop --command") }), resolveModel: (route) => route, roster: rosterOf(entries), asks, records, askIdFor: () => `ask:${++askNumber}`,
		legacy: legacyQueue("workers", join(state, "requests")),
	});
	const actions = restarted();
	/** A line a node opened to Workers, through the daemon's verb. */
	const line = (kind: string, input: unknown, id: string) => kit.handle(nodeContextId(OWNER, "research")).open({ to: "workers", kind, input, id });
	/** A line a node tree written before SDK-08 files: the old kit's file in Workers' old queue. */
	const oldLine = (kind: string, input: unknown, id: string, outcome: object = { state: "pending" }) => {
		mkdirSync(join(state, "requests", "workers"), { recursive: true });
		writeFileSync(join(state, "requests", "workers", `${id}.json`), JSON.stringify({ id, kind, from: nodeContextId(OWNER, "research"), to: "workers", input, openedAt: "2026-09-17T10:04:00.000Z", outcome }));
	};
	/** Workers' props as its next pass reads them. */
	const ctx = () => kit.props("workers");
	return { ...faked, records, asks, actions, restarted, line, oldLine, ctx, kit, state };
};

const twoStages = (): BoardShape[] => [box("b1", "Research"), box("b2", "Build", { x: 200 }), box("b3", undefined), arrow("a1", "b1", "b2"), { id: "t1", kind: "text", x: 0, y: 0, text: "Plan" }];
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

	const first = (await f.actions.define.run(f.tend, defined() as never, home(OWNER))) as { nodes: { id: string; title: string; contextId: string; running: boolean; written: boolean; produces: string[]; consumes: string[] }[]; edges: unknown[]; warnings: string[]; next: string };
	expect(first.nodes).toEqual([
		{ id: "research", title: "Research", contextId: nodeContextId(OWNER, "research"), running: false, written: true, produces: [], consumes: [] },
		{ id: "build", title: "Build", contextId: nodeContextId(OWNER, "build"), running: false, written: true, produces: [], consumes: [] },
	]);
	expect(first.edges).toEqual([{ from: "research", to: "build", via: "move" }]);
	expect(first.warnings).toEqual([]);
	expect(first.next).toContain("lock {}");
	const record = (await f.records.read(OWNER))!;
	expect(record.board).toBe("plan");
	expect(record.name).toBeUndefined();
	expect(record.nodes[0]).toMatchObject({ title: "Research", shape: "b1", model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high", activated: null, occupants: [], passed: [] });
	expect(record.edges).toEqual([{ from: "research", to: "build", shape: "a1", drawn: "board", taken: [] }]);
	for (const node of record.nodes) {
		const draft = await readDraft(node.directory);
		expect(draft.sourceDigest).toBe(node.digest);
		expect(draft.manifest.files.map((file) => file.path)).toEqual(["lib/node-machine.ts", "lib/workflow-node.ts", "node.json", "tend.context.ts", "tend.view.tsx"]);
		const nodeFile = JSON.parse(readFileSync(join(node.directory, "node.json"), "utf8"));
		expect(nodeFile).not.toHaveProperty("inbox");
		expect(nodeFile).toMatchObject({ id: node.id, contextId: node.contextId, title: node.title, owner: OWNER, home: "workers", owned: true, record: f.records.path(OWNER), handoffs: f.records.handoffs(OWNER) });
		expect(Object.keys(nodeFile.siblings)).toEqual(["research", "build"]);
		expect(nodeFile.edges).toEqual([{ from: "research", to: "build", via: "move" }]);
	}
	/* The nodes muted, then the unit's own shapes: the frame behind everything with its caption, the owner card linked to the owner at home (v4 §3). */
	expect(f.patches).toEqual([[
		{ op: "set", id: "b1", fields: { color: "muted" } },
		{ op: "set", id: "b2", fields: { color: "muted" } },
		{ op: "add", at: 0, shape: { id: frameShapeId(record), kind: "rect", x: -28, y: -28, w: 376, h: 104, color: "muted" } },
		{ op: "add", at: 1, shape: { id: captionShapeId(record), kind: "text", x: -16, y: -22, text: "workflow", color: "muted", size: "s" } },
		{ op: "add", shape: { id: ownerShapeId(record), kind: "rect", x: -28, y: 100, w: 168, h: 56, text: "owner", color: "muted" } },
		{ op: "link", id: ownerShapeId(record), session: OWNER },
	]]);
	expect(f.shapes.find((shape) => shape.id === "b1")).toMatchObject({ text: "Research", color: "muted" });
	expect(await f.records.read(OWNER)).toMatchObject({ frame: { shape: frameShapeId(record) }, ownerCard: { shape: ownerShapeId(record) } });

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

	/* The record's digest is the tree's, as the daemon will read it; lock writes the record once for every node that came up. */
	for (const node of (await f.records.read(OWNER))!.nodes) expect((await readDraft(node.directory)).sourceDigest).toBe(node.digest);
	let updates = 0;
	const update = f.records.update;
	f.records.update = (owner, change) => { updates += 1; return update(owner, change); };
	const locked = await f.actions.lock.run(f.tend, {} as never, home(OWNER));
	expect(locked).toEqual({ activated: ["research", "build"], running: ["research", "build"] });
	expect(updates).toBe(1);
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
	const host = (f.tend as unknown as { stations: { host: (input: { expectedContextId: string }) => Promise<unknown> } }).stations.host;
	(f.tend as unknown as { stations: { host: unknown } }).stations.host = async (input: { expectedContextId: string }) => {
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
		model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high", catalogue: ["next", "leave", "report", "hand", "delegate", "requestTunnel", "releaseTunnel"],
	});
	expect(f.calls).toEqual([
		{ verb: "configure", input: { id: OWNER, setting: "model", value: "litellm/openai/us/gpt-5.6-sol" } },
		{ verb: "configure", input: { id: OWNER, setting: "effort", value: "high" } },
		{ verb: "move", input: { id: OWNER, contextId: nodeContextId(OWNER, "research") } },
	]);
	const research = (await f.records.read(OWNER))!.nodes[0]!;
	expect(research.occupants).toEqual([OWNER]);
	expect(research.passed).toEqual([{ session: OWNER, model: "anthropic/claude-opus-5", thinkingLevel: "medium", enteredAt: "2026-09-17T10:00:00.000Z", messageRevisionAt: { entered: 5 } }]);
	/* The owner stands in a node: the box carries its link, the owner card lets go (a session links at most one shape). */
	expect(f.patches).toEqual([[{ op: "set", id: "b1", fields: { color: "accent" } }, { op: "link", id: "b1", session: OWNER }, { op: "unlink", id: ownerShapeId({ owner: OWNER }) }]]);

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
	expect(f.calls[2]).toEqual({ verb: "configure", input: { id: OWNER, setting: "model", value: "anthropic/claude-opus-5" } });
	expect((await f.records.read(OWNER))!.nodes[0]!.passed).toEqual([]);
	f.tend.sessions.move = move;
});

test("the inbox's traversed and left lines: passed closes and opens with the restore the kit carried, a board arrow taken turns green, a pair nobody drew gets one amber arrow — ever — and a node left with an outcome turns green, a failed one brick", async () => {
	const f = fixture([...twoStages(), box("b5", "Review")]);
	await f.actions.define.run(f.tend, { ...defined(), nodes: [...defined().nodes, { id: "review", shape: "b5", prompt: "Review the build." }] } as never, home(OWNER));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER));
	await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER));
	f.patches.splice(0);

	const line = f.line;
	await line("traversed", { owner: OWNER, from: "research", to: "build", session: OWNER, at: "2026-09-17T10:05:00.000Z", restore: { model: "anthropic/claude-opus-5", thinkingLevel: "medium" }, revision: 8 }, "line-1");
	expect(await f.actions.settleInbox(f.tend, f.ctx())).toBe(1);
	expect(f.ctx().requests).toEqual([]);
	expect(f.kit.props(nodeContextId(OWNER, "research")).asked.map((request) => request.outcome.state)).toEqual(["settled"]);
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
	await line("traversed", { owner: OWNER, from: "build", to: "review", session: OWNER, at: "2026-09-17T10:06:00.000Z", restore: { model: "anthropic/claude-opus-5", thinkingLevel: "medium" } }, "line-2");
	await f.actions.settleInbox(f.tend, f.ctx());
	record = (await f.records.read(OWNER))!;
	const drawn = arrowShapeId(record, "build", "review");
	expect(record.edges[1]).toEqual({ from: "build", to: "review", shape: drawn, drawn: "workers", text: "went", taken: [{ session: OWNER, at: "2026-09-17T10:06:00.000Z" }] });
	expect(f.patches[0]).toContainEqual({ op: "add", shape: { id: drawn, kind: "arrow", from: "b2", to: "b5", route: "auto", text: "went", color: "amber" } });
	await line("traversed", { owner: OWNER, from: "review", to: "build", session: OWNER, at: "t", restore: {} }, "line-3");
	await line("traversed", { owner: OWNER, from: "build", to: "review", session: OWNER, at: "t2", restore: {} }, "line-4");
	await f.actions.settleInbox(f.tend, f.ctx());
	record = (await f.records.read(OWNER))!;
	expect(record.edges.filter((edge) => edge.from === "build" && edge.to === "review")).toHaveLength(1);
	expect(record.edges.find((edge) => edge.from === "build" && edge.to === "review")!.taken).toHaveLength(2);
	expect(f.shapes.filter((shape) => shape.kind === "arrow")).toHaveLength(3);
	f.patches.splice(0);

	await line("left", { owner: OWNER, node: "review", session: OWNER, outcome: "failed: tests red", at: "2026-09-17T10:09:00.000Z", revision: 11 }, "line-5");
	await line("left", { owner: "nobody", node: "review", session: OWNER, at: "t" }, "line-6");
	expect(await f.actions.settleInbox(f.tend, f.ctx())).toBe(2);
	record = (await f.records.read(OWNER))!;
	expect(record.nodes[2]!.occupants).toEqual([]);
	expect(record.nodes[2]!.passed.at(-1)).toMatchObject({ leftAt: "2026-09-17T10:09:00.000Z", outcome: "failed: tests red", messageRevisionAt: { left: 11 } });
	/* Home again, the owner card takes the link back. */
	expect(f.patches).toEqual([[{ op: "set", id: "b5", fields: { color: "brick" } }, { op: "unlink", id: "b5" }, { op: "link", id: ownerShapeId(record), session: OWNER }]]);
	expect(f.shapes.find((shape) => shape.id === "b2")).toMatchObject({ color: "green" });
	expect(f.shapes.find((shape) => shape.id === "b1")).toMatchObject({ text: "Research", x: 0, w: 120 });
});

test("a node tree still running the old kit files its lines on disk: Workers records them as it records the daemon's, and each file goes; an answered one only goes", async () => {
	const f = fixture(twoStages());
	await f.actions.define.run(f.tend, defined() as never, home(OWNER));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER));
	await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER));
	f.oldLine("traversed", { owner: OWNER, from: "research", to: "build", session: OWNER, at: "2026-09-17T10:05:00.000Z", restore: {}, revision: 8 }, "old-1");
	f.oldLine("left", { owner: OWNER, node: "build", session: OWNER, at: "2026-09-17T10:01:00.000Z" }, "old-0", { state: "settled", result: {}, at: "2026-09-17T10:02:00.000Z" });
	expect(await f.actions.settleInbox(f.tend, f.ctx())).toBe(1);
	const record = (await f.records.read(OWNER))!;
	expect(record.nodes[0]!.occupants).toEqual([]);
	expect(record.nodes[1]!.occupants).toEqual([OWNER]);
	expect(record.edges[0]!.taken).toEqual([{ session: OWNER, at: "2026-09-17T10:05:00.000Z" }]);
	expect(readdirSync(join(f.state, "requests", "workers"))).toEqual([]);
	expect(await f.actions.settleInbox(f.tend, f.ctx())).toBe(0);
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
	await expect(f.actions.landPromotion.run(f.tend, { askId: "ask:1" } as never, home(OWNER))).rejects.toThrow("changed since the person saw it");
	writeFileSync(join(build.promotion!.directory, "node.json"), `${JSON.stringify(copy, null, "\t")}\n`);
	const landed = (await f.actions.landPromotion.run(f.tend, { askId: "ask:1" } as never, home(OWNER))) as StationLoadReceipt & { moved: string[]; released: boolean };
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
	await expect(f.actions.landPromotion.run(f.tend, { askId: second.askId } as never, home(OWNER))).rejects.toThrow('The person refused promoting node "research"');
	expect(f.loads).toHaveLength(1);

	/* A release the daemon refuses lands the promotion all the same and says the copy stands. */
	const third = (await f.actions.promote.run(f.tend, { node: "research", name: "research", summary: "Once more." } as never, home(OWNER))) as { askId: string };
	f.asks.settle(third.askId, { by: { kind: "you" }, value: null, confirmed: true });
	(f.tend as unknown as { stations: { release: unknown } }).stations.release = async () => { throw new Error('The session-owned context "x" cannot be released: its owner "sess-owner" is not in "workers".'); };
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

test("delegate into a node refuses frontline, needs a running node, and from inside a node draws the spawned arrow once; a landed Worker is entered on the tick its session is here; a session standing in a node comes home and is recorded as dismissed, its archive left to Workers", async () => {
	const entries: RosterEntry[] = [subWorker()];
	const f = fixture(twoStages(), entries);
	await expect(f.actions.delegating(f.tend, home(OWNER), { role: "frontline", node: "research" })).rejects.toThrow("Everything sent into a node is background");
	expect(await f.actions.delegating(f.tend, home(OWNER), { role: "frontline" })).toEqual({});
	expect(await f.actions.delegating(f.tend, you, { role: "background" })).toEqual({});
	await f.actions.define.run(f.tend, defined() as never, home(OWNER, SUB));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER, SUB));
	expect(await f.actions.delegating(f.tend, home(OWNER), { role: "background", node: "build" })).toEqual({ node: "build" });
	expect((await f.records.read(OWNER))!.edges).toHaveLength(1);

	/* The owner stands in research and delegates into build: the pair has a board arrow, so nothing is added; into itself, nothing either. */
	await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER, SUB));
	const inResearch: ActionProps = { ...home(), id: nodeContextId(OWNER, "research"), sessions: [session(OWNER)], caller: { kind: "agent", sessionId: OWNER } };
	expect(await f.actions.delegating(f.tend, inResearch, { role: "background", node: "build" })).toEqual({ node: "build" });
	expect((await f.records.read(OWNER))!.edges).toHaveLength(1);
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

	/* Coming home before a dismiss: the move, the stay closed as dismissed, no archive of its own. A stranger's is refused; a session in no node is nobody's here. */
	entries.push({ slot: "slot-other", role: "background", origin: { kind: "session", sessionId: "sess-else" }, supervisor: "sess-else", root: "slot-else", goal: "x", sessionId: "sess-other" });
	expect(await f.actions.standingUnder(OWNER)).toEqual([OWNER, "sess-new"]);
	expect(await f.actions.comeHome(f.tend, home(OWNER), "sess-other")).toBe(false);
	await expect(f.actions.comeHome(f.tend, { ...home(), caller: { kind: "agent", sessionId: "sess-else" } }, "sess-new")).rejects.toThrow("only its own direct background child");
	f.calls.splice(0);
	expect(await f.actions.comeHome(f.tend, home(OWNER), "sess-new")).toBe(true);
	expect(f.calls).toEqual([{ verb: "move", input: { id: "sess-new", contextId: "workers" } }]);
	const review = (await f.records.read(OWNER))!.nodes[2]!;
	expect(review.occupants).toEqual([]);
	expect(review.passed.at(-1)).toMatchObject({ session: "sess-new", outcome: "dismissed", leftAt: "2026-09-17T10:00:00.000Z" });
	expect(await f.actions.comeHome(f.tend, home(OWNER), "sess-new")).toBe(false);
	expect(await f.actions.standingUnder(OWNER)).toEqual([OWNER]);
	expect(await f.actions.standingUnder("sess-nobody")).toEqual([]);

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
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS)),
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

/* ————— the plan (v4 §1, R3.3–5), the frame (v4 §3, R3.8), the artefact carried (R3.1–2, R3.9), the ledger ————— */

const bare = (id: string, from: string, to: string): BoardShape => ({ id, kind: "arrow", from, to });
const threeStages = (): BoardShape[] => [box("b1", "Research"), box("b2", "Build", { x: 200 }), box("b5", "Review", { x: 400 }), arrow("a1", "b1", "b2"), bare("a2", "b2", "b5")];
type Plan = { board: string; name?: string; nodes: Record<string, unknown>[]; edges?: Record<string, unknown>[] };
const planned = (over: Partial<Plan> = {}): Plan => ({
	board: "plan",
	nodes: [
		{ id: "research", shape: "b1", prompt: "Read the code and name the seams.", produces: [{ name: "findings", kind: "text", description: "The seams, one line each." }], consumes: ["ticket"] },
		{ id: "build", shape: "b2", prompt: "Build what the research named.", consumes: ["findings"], produces: [{ name: "diff", kind: "file", description: "The patch." }] },
		{ id: "review", shape: "b5", prompt: "Review the diff.", consumes: ["diff"] },
	],
	edges: [
		{ from: "research", to: "build", via: "move", handoff: { name: "findings", inject: "prompt" } },
		{ from: "build", to: "review", via: "spawn", handoff: { name: "diff", inject: "workspace", path: ".tend/handoff/diff.patch" } },
	],
	...over,
});
const withNodes = (plan: Plan, change: (node: Record<string, unknown>) => Record<string, unknown>): Plan => ({ ...plan, nodes: plan.nodes.map(change) });

test("define's plan checks, by name and in order: no arrow (draw it first), reversed against the arrow, two arrows on a pair, a handoff the source does not produce, one the target does not consume, a consumed name nothing hands over — the entry node exempt —, workspace on a text, workspace without a path, the frame named as a node; a produced artefact nothing carries is a warning; the record carries via and handoff, an unlisted arrow is a bare move, the name is the sheet's", async () => {
	const f = fixture(threeStages());
	const define = (plan: Plan) => f.actions.define.run(f.tend, plan as never, home(OWNER));
	await expect(define(planned({ edges: [{ from: "research", to: "review", via: "move" }] }))).rejects.toThrow('No arrow joins research → review on board "plan"; draw it first.');
	await expect(define(planned({ edges: [{ from: "build", to: "research", via: "move" }] }))).rejects.toThrow("edges entry build → research runs against the arrow, which is drawn research → build; reverse the entry or the arrow.");
	await expect(define(planned({ edges: [{ from: "research", to: "build", via: "move" }, { from: "research", to: "build", via: "spawn" }] }))).rejects.toThrow("edges lists research → build twice.");
	await expect(define(planned({ edges: [{ from: "research", to: "nope", via: "move" }] }))).rejects.toThrow('edges names node "nope", which is not in nodes.');
	f.shapes.push(bare("a3", "b1", "b2"));
	await expect(define(planned())).rejects.toThrow("Two arrows join research → build (a1, a3); one arrow per pair — remove one.");
	f.shapes.pop();
	f.shapes.push(bare("a4", "b5", "b1"));
	const looped = (await define(planned())) as { edges: { from: string; to: string }[] };
	expect(looped.edges.some((edge) => edge.from === "review" && edge.to === "research")).toBe(true);
	await f.records.remove(OWNER);
	f.shapes.splice(0, f.shapes.length, ...f.shapes.filter((shape) => shape.id !== "a4" && !shape.id.startsWith("wf-")));
	await expect(define(planned({ edges: [{ from: "research", to: "build", via: "move", handoff: { name: "notes", inject: "prompt" } }] }))).rejects.toThrow('edge research → build hands over "notes", which node "research" does not produce; list it under research\'s produces.');
	await expect(define(withNodes(planned(), (node) => (node.id === "build" ? { ...node, consumes: [] } : node)))).rejects.toThrow('edge research → build hands over "findings", which node "build" does not consume; list it under build\'s consumes.');
	await expect(define(planned({ edges: [planned().edges![0]!] }))).rejects.toThrow('Node "review" consumes "diff", but no edge into it hands that over; declare it on an edge\'s handoff, or drop it from consumes.');
	await expect(define(planned({ edges: [{ from: "research", to: "build", via: "move", handoff: { name: "findings", inject: "workspace", path: "x" } }, planned().edges![1]!] }))).rejects.toThrow('handoff "findings" is a text; inject: "workspace" needs a file or files — use prompt or mail.');
	await expect(define(planned({ edges: [planned().edges![0]!, { from: "build", to: "review", via: "spawn", handoff: { name: "diff", inject: "workspace" } }] }))).rejects.toThrow('handoff "diff" is injected into the workspace; give the edge\'s handoff a path, relative to the target\'s checkout.');
	expect(await f.records.read(OWNER)).toBeNull();

	const defined = (await define(withNodes(planned({ name: "grooming" }), (node) => (node.id === "research" ? { ...node, produces: [...(node.produces as unknown[]), { name: "notes", kind: "text", description: "Asides." }] } : node)))) as { name: string; edges: unknown[]; warnings: string[] };
	expect(defined.name).toBe("grooming");
	expect(defined.warnings).toEqual(['Node "research" produces "notes", which no edge carries.']);
	expect(defined.edges).toEqual([
		{ from: "research", to: "build", via: "move", handoff: { name: "findings", inject: "prompt" } },
		{ from: "build", to: "review", via: "spawn", handoff: { name: "diff", inject: "workspace", path: ".tend/handoff/diff.patch" } },
	]);
	const record = (await f.records.read(OWNER))!;
	expect(record.name).toBe("grooming");
	expect(record.nodes[0]).toMatchObject({ produces: [{ name: "findings", kind: "text", description: "The seams, one line each." }, { name: "notes", kind: "text", description: "Asides." }], consumes: ["ticket"] });
	expect(record.edges[1]).toMatchObject({ shape: "a2", drawn: "board", via: "spawn", handoff: { name: "diff", inject: "workspace", path: ".tend/handoff/diff.patch" } });
	/* Rule 2 amended: the bare spawn arrow wears its via; Brian's "then" on the move arrow stands. */
	expect(f.shapes.find((shape) => shape.id === "a2")).toMatchObject({ text: "spawn" });
	expect(f.shapes.find((shape) => shape.id === "a1")).toMatchObject({ text: "then" });
	const nodeFile = JSON.parse(readFileSync(join(record.nodes[1]!.directory, "node.json"), "utf8")) as { edges: unknown[]; siblings: Record<string, { produces?: unknown[] }> };
	expect(nodeFile.edges).toEqual(defined.edges);
	expect(nodeFile.siblings.build!.produces).toEqual([{ name: "diff", kind: "file", description: "The patch." }]);

	/* The frame is Workers' own: a node may not name it. An unlisted arrow reads as a plain move. */
	await expect(define(withNodes(planned(), (node) => (node.id === "review" ? { ...node, shape: frameShapeId(record) } : node)))).rejects.toThrow(`Shape "${frameShapeId(record)}" is the workflow's own frame or owner card, not a stage; draw a box for node "review".`);
	const plain = (await define(withNodes(planned({ edges: [] }), (node) => ({ ...node, consumes: node.id === "research" ? ["ticket"] : [] })))) as { edges: unknown[] };
	expect(plain.edges).toEqual([{ from: "research", to: "build", via: "move" }, { from: "build", to: "review", via: "move" }]);
	expect((await f.records.read(OWNER))!.edges.every((edge) => edge.via === undefined && edge.handoff === undefined)).toBe(true);
	/* The sheet's name wins over define's. */
	f.tend.board.read = (async (input: { session: string; board: string }) => ({ boards: { [input.board]: { name: "Sprint grooming", revision: 9, shapes: [...f.shapes] } }, owner: { session: input.session } })) as never;
	expect(((await define(planned({ name: "grooming" }))) as { name: string }).name).toBe("Sprint grooming");
	/* An edge whose from is occupied does not change under the occupant. */
	await f.records.update(OWNER, (held) => ({ ...held, nodes: held.nodes.map((node) => (node.id === "research" ? { ...node, occupants: [SUB] } : node)) }));
	await expect(define(planned({ edges: [{ from: "research", to: "build", via: "move", handoff: { name: "findings", inject: "mail" } }, planned().edges![1]!] }))).rejects.toThrow('Edge research → build changes while sess-sub stand(s) in "research"; wait for them to leave.');
});

test("the frame and the owner card: drawn once at define, re-fitted when Brian moves a box, never re-added once he removed them; the record says removed", async () => {
	const f = fixture(threeStages());
	await f.actions.define.run(f.tend, planned() as never, home(OWNER));
	const record = (await f.records.read(OWNER))!;
	const frame = () => f.shapes.find((shape) => shape.id === frameShapeId(record)) as unknown as { x: number; y: number; w: number; h: number } | undefined;
	expect(frame()).toMatchObject({ x: -28, y: -28, w: 576, h: 104 });
	expect(record).toMatchObject({ frame: { shape: frameShapeId(record) }, ownerCard: { shape: ownerShapeId(record) } });
	expect(f.shapes.filter((shape) => shape.id === frameShapeId(record))).toHaveLength(1);
	f.patches.splice(0);

	/* Brian drags Review right: the frame follows on the next define; nothing else of his moves. */
	f.shapes.splice(0, f.shapes.length, ...f.shapes.map((shape) => (shape.id === "b5" ? ({ ...shape, x: 700 } as BoardShape) : shape)));
	await f.actions.define.run(f.tend, planned() as never, home(OWNER));
	expect(frame()).toMatchObject({ x: -28, y: -28, w: 876, h: 104 });
	expect(f.patches.flat()).toEqual([
		{ op: "set", id: frameShapeId(record), fields: { x: -28, y: -28, w: 876, h: 104 } },
	]);
	expect(f.shapes.find((shape) => shape.id === "b5")).toMatchObject({ x: 700, text: "Review" });
	expect(f.shapes.filter((shape) => shape.id === frameShapeId(record))).toHaveLength(1);

	/* Brian removes the frame and the owner card: the next draws add nothing back, and the record says so. */
	f.shapes.splice(0, f.shapes.length, ...f.shapes.filter((shape) => ![frameShapeId(record), captionShapeId(record), ownerShapeId(record)].includes(shape.id)));
	f.patches.splice(0);
	await f.actions.define.run(f.tend, planned() as never, home(OWNER));
	expect(f.patches.flat().filter((op) => op.op === "add")).toEqual([]);
	expect(await f.records.read(OWNER)).toMatchObject({ frame: "removed", ownerCard: "removed" });
	await f.actions.lock.run(f.tend, {} as never, home(OWNER));
	await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER));
	expect(f.shapes.some((shape) => shape.id === frameShapeId(record) || shape.id === ownerShapeId(record))).toBe(false);
});

const handoffsOf = (f: ReturnType<typeof fixture>) => {
	const root = f.records.handoffs(OWNER);
	return { root, ids: () => (existsSync(root) ? readdirSync(root).sort() : []), read: (id: string) => JSON.parse(readFileSync(join(root, id, "handoff.json"), "utf8")) as Record<string, unknown> };
};
const inNode = (node: string, ...ids: string[]): ActionProps => ({ ...home(), id: nodeContextId(OWNER, node), sessions: ids.map((id) => session(id)), caller: { kind: "agent", sessionId: OWNER } });

test("delegate { node, handoff } from inside a node: refused when the edge declares one and none is given, or an undeclared one; refused into a shared workspace when it lands there; given, stored and linked into the ledger, the brief carries the fenced section for prompt and workspace (naming the path), not for mail; from home, { name } alone takes the latest one a leave stored, or is refused", async () => {
	const f = fixture(threeStages());
	await f.actions.define.run(f.tend, planned() as never, home(OWNER, SUB));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER, SUB));
	await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER, SUB));
	const store = handoffsOf(f);
	const delegating = (ctx: ActionProps, input: Record<string, unknown>) => f.actions.delegating(f.tend, ctx, { role: "background", goal: "Build it", ...input } as never);

	await expect(delegating(home(OWNER), { handoff: { name: "findings", text: "x" } })).rejects.toThrow("A handoff rides a delegate into a node: pass node as well.");
	await expect(delegating(inNode("research", OWNER), { node: "build" })).rejects.toThrow('edge research → build hands over "findings"; pass handoff: { name: "findings", text } (or paths for a file).');
	await expect(delegating(inNode("research", OWNER), { node: "build", handoff: { name: "diff", text: "x" } })).rejects.toThrow('edge research → build declares no handoff "diff"; it hands over "findings".');
	await expect(delegating(inNode("research", OWNER), { node: "review", handoff: { name: "findings", text: "x" } })).rejects.toThrow('edge research → review declares no handoff "findings"; it hands over nothing — define the edge with a handoff first.');
	expect(store.ids()).toEqual([]);

	const sent = (await delegating(inNode("research", OWNER), { node: "build", handoff: { name: "findings", text: "two seams" } })) as { node: string; goal: string; handoff: string };
	expect(sent.node).toBe("build");
	expect(sent.goal).toBe('Build it\n\n<handoff name="findings" from="research">\nThe seams, one line each.\ntwo seams\n</handoff>');
	expect(store.ids()).toEqual([sent.handoff]);
	expect(store.read(sent.handoff)).toMatchObject({ edge: { from: "research", to: "build" }, name: "findings", body: "two seams", producedBy: OWNER, inject: "prompt" });
	expect((await f.records.read(OWNER))!.handoffs).toEqual([{ id: sent.handoff, edge: { from: "research", to: "build" }, name: "findings", kind: "text", producedBy: OWNER, at: "2026-09-17T10:00:00.000Z", body: "two seams" }]);

	/* Files into the workspace: the brief names the edge's path; a shared checkout is refused (R3.9). */
	const patch = join(f.state, "diff.patch");
	writeFileSync(patch, "--- a\n");
	await f.records.update(OWNER, (held) => ({ ...held, nodes: held.nodes.map((node) => ({ ...node, occupants: node.id === "build" ? [OWNER] : [] })) }));
	await expect(delegating(inNode("build", OWNER), { node: "review", workspace: { mode: "shared" }, handoff: { name: "diff", paths: [patch] } })).rejects.toThrow(`handoff "diff" lands in the workspace, and a shared checkout is the person's: delegate with an isolated workspace, or redefine the edge's inject as prompt or mail.`);
	const spawned = (await delegating(inNode("build", OWNER), { node: "review", workspace: { mode: "isolated" }, handoff: { name: "diff", paths: [patch] } })) as { goal: string; handoff: string };
	expect(spawned.goal).toBe('Build it\n\n<handoff name="diff" from="build">\nThe patch.\nFiles: diff.patch, written at .tend/handoff/diff.patch\n</handoff>');
	expect(existsSync(join(store.root, spawned.handoff, "files", "diff.patch"))).toBe(true);

	/* Mail: the brief stays bare; the section reaches the sub-worker when it lands. */
	await f.records.update(OWNER, (held) => ({ ...held, edges: held.edges.map((edge) => (edge.from === "research" ? { ...edge, handoff: { name: "findings", inject: "mail" as const } } : edge)), nodes: held.nodes.map((node) => ({ ...node, occupants: node.id === "research" ? [OWNER] : [] })) }));
	const mailed = (await delegating(inNode("research", OWNER), { node: "build", handoff: { name: "findings", text: "by mail" } })) as { goal: string };
	expect(mailed.goal).toBe("Build it");

	/* From home, by name: the latest a leave stored for that node; nothing stored is refused; content from home rides the one edge that declares it. */
	await f.records.update(OWNER, (held) => ({ ...held, nodes: held.nodes.map((node) => ({ ...node, occupants: [] })) }));
	await expect(delegating(home(OWNER), { node: "review", handoff: { name: "diff" } })).rejects.toThrow('No stored handoff "diff" waits for node "review": leave the producing node with handoff: { name: "diff", text } first, or pass text or paths here.');
	/* One a launch already took is not offered again; one a leave stored (no target, unreserved) is — once. */
	await expect(delegating(home(OWNER), { node: "build", handoff: { name: "findings" } })).rejects.toThrow('No stored handoff "findings" waits for node "build"');
	const left = handoffStore(store.root).write({ id: "hd-left", edge: { from: "research", to: "build" }, artefact: { name: "findings", kind: "text", description: "The seams, one line each." }, inject: "mail", producedBy: OWNER, at: "2026-09-17T10:20:00.000Z", given: { name: "findings", text: "left behind" } });
	const named = (await delegating(home(OWNER), { node: "build", handoff: { name: "findings" } })) as { handoff: string; goal: string };
	expect(named.handoff).toBe(left.id);
	expect(named.goal).toBe("Build it");
	expect(store.read(left.id)).toMatchObject({ reserved: true });
	await expect(delegating(home(OWNER), { node: "build", handoff: { name: "findings" } })).rejects.toThrow('No stored handoff "findings" waits for node "build"');
	const fromHome = (await delegating(home(OWNER), { node: "review", handoff: { name: "diff", paths: [patch] } })) as { handoff: string; goal: string };
	expect(store.read(fromHome.handoff)).toMatchObject({ edge: { from: "build", to: "review" }, producedBy: OWNER });
	await expect(delegating(home(OWNER), { node: "review", handoff: { name: "findings", text: "x" } })).rejects.toThrow('No edge into "review" hands over "findings"');
});

test("landing: the artefact reaches the launched session before it enters — files copied into its isolated checkout at the edge's path; a shared checkout is never written, the stored path is mailed instead; mail inject sends the section; the ledger records deliveredTo with how", async () => {
	const entries: RosterEntry[] = [subWorker()];
	const f = fixture(threeStages(), entries);
	await f.actions.define.run(f.tend, planned() as never, home(OWNER, SUB));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER, SUB));
	await f.actions.enter.run(f.tend, { node: "build" } as never, home(OWNER, SUB));
	const store = handoffsOf(f);
	const patch = join(f.state, "diff.patch");
	writeFileSync(patch, "--- a\n+++ b\n");
	const spawned = (await f.actions.delegating(f.tend, inNode("build", OWNER), { role: "background", goal: "Review it", node: "review", handoff: { name: "diff", paths: [patch] } } as never)) as { handoff: string };

	const clone = join(f.state, "clone-isolated");
	entries.push({ slot: "slot-rev", role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER, root: "slot-owner", goal: "Review it", sessionId: "sess-rev", launch: { workspace: { mode: "isolated", repository: "monorepo", branch: "main" }, node: "review", handoff: spawned.handoff }, workspace: { mode: "isolated", cwd: clone, repository: "monorepo", branch: "main" } });
	let copiedAtMove = false;
	const move = f.tend.sessions.move;
	f.tend.sessions.move = async (id: string, contextId: string) => { copiedAtMove = existsSync(join(clone, ".tend/handoff/diff.patch")); return move(id, contextId); };
	expect(await f.actions.landed(f.tend, home(OWNER, SUB, "sess-rev"), { sessionId: "sess-rev" })).toEqual(["sess-rev"]);
	expect(copiedAtMove).toBe(true);
	expect(readFileSync(join(clone, ".tend/handoff/diff.patch"), "utf8")).toBe("--- a\n+++ b\n");
	expect(store.read(spawned.handoff)).toMatchObject({ deliveredTo: { session: "sess-rev", how: "workspace" } });
	expect((await f.records.read(OWNER))!.handoffs!.find((handoff) => handoff.id === spawned.handoff)).toMatchObject({ paths: ["diff.patch"], deliveredTo: { session: "sess-rev", at: "2026-09-17T10:00:00.000Z", how: "workspace" } });
	expect(f.calls.filter((call) => call.verb === "send")).toEqual([]);
	f.tend.sessions.move = move;

	/* A shared checkout: nothing lands in it; the section names the stored files and goes as mail. */
	await f.records.update(OWNER, (held) => ({ ...held, nodes: held.nodes.map((node) => (node.id === "review" ? { ...node, occupants: [], passed: [] } : node)) }));
	const again = (await f.actions.delegating(f.tend, inNode("build", OWNER), { role: "background", goal: "Review it", node: "review", handoff: { name: "diff", paths: [patch] } } as never)) as { handoff: string };
	entries.push({ slot: "slot-shared", role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER, root: "slot-owner", goal: "Review it", sessionId: "sess-shared", launch: { workspace: { mode: "shared", repository: "monorepo", branch: "main" }, node: "review", handoff: again.handoff }, workspace: { mode: "shared", cwd: join(f.state, "brians-checkout") } });
	f.calls.splice(0);
	expect(await f.actions.landed(f.tend, home(OWNER, SUB, "sess-shared"), { sessionId: "sess-shared" })).toEqual(["sess-shared"]);
	expect(existsSync(join(f.state, "brians-checkout"))).toBe(false);
	expect(f.calls.filter((call) => call.verb === "send")).toEqual([{ verb: "send", input: { id: "sess-shared", body: `<handoff name="diff" from="build">\nThe patch.\nFiles: diff.patch, written at ${join(store.root, again.handoff, "files")}\n</handoff>` } }]);
	expect(store.read(again.handoff)).toMatchObject({ deliveredTo: { session: "sess-shared", how: "mail" } });

	/* Mail inject: the brief was bare, the section arrives on landing. */
	await f.records.update(OWNER, (held) => ({ ...held, edges: held.edges.map((edge) => (edge.from === "research" ? { ...edge, handoff: { name: "findings", inject: "mail" as const } } : edge)), nodes: held.nodes.map((node) => ({ ...node, occupants: node.id === "research" ? [OWNER] : [] })) }));
	const mailed = (await f.actions.delegating(f.tend, inNode("research", OWNER), { role: "background", goal: "Build it", node: "build", handoff: { name: "findings", text: "the seams" } } as never)) as { handoff: string };
	entries.push({ slot: "slot-mail", role: "background", origin: { kind: "session", sessionId: OWNER }, supervisor: OWNER, root: "slot-owner", goal: "Build it", sessionId: "sess-mail", launch: { workspace: { mode: "isolated", repository: "monorepo", branch: "main" }, node: "build", handoff: mailed.handoff } });
	f.calls.splice(0);
	await f.actions.landed(f.tend, home(OWNER, SUB, "sess-mail"), { sessionId: "sess-mail" });
	expect(f.calls.filter((call) => call.verb === "send")).toEqual([{ verb: "send", input: { id: "sess-mail", body: '<handoff name="findings" from="research">\nThe seams, one line each.\nthe seams\n</handoff>' } }]);
	expect((await f.records.read(OWNER))!.handoffs!.find((handoff) => handoff.id === mailed.handoff)).toMatchObject({ deliveredTo: { session: "sess-mail", how: "mail" } });
});

test("the ledger from the inbox: a traversed line's handoff is linked as the kit stored it; a handed line records one delivery per recipient, late for one who had left; a left line marks mail that landed after the exit late and an edge whose declared handoff the stay never produced as not handed over; deliveries the kit wrote on disk are synced", async () => {
	const f = fixture(threeStages());
	await f.actions.define.run(f.tend, planned({ edges: [...planned().edges!] }) as never, home(OWNER, SUB));
	await f.records.update(OWNER, (held) => ({ ...held, edges: held.edges.map((edge) => (edge.from === "build" ? { ...edge, via: "send" as const, handoff: { name: "diff", inject: "mail" as const } } : edge)) }));
	await f.actions.lock.run(f.tend, {} as never, home(OWNER, SUB));
	await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER, SUB));
	await f.actions.enter.run(f.tend, { node: "review", session: SUB } as never, home(OWNER, SUB));
	const store = handoffStore(f.records.handoffs(OWNER));
	const artefact = { name: "findings", kind: "text" as const, description: "The seams, one line each." };
	const line = f.line;

	/* The kit stored it before moving; the line only links it. */
	const findings = { id: "hd-1", edge: { from: "research", to: "build" }, artefact, inject: "prompt" as const, producedBy: OWNER, at: "2026-09-17T10:04:00.000Z", given: { name: "findings", text: "two seams" }, target: OWNER, deliveredTo: { session: OWNER, at: "2026-09-17T10:04:00.000Z", how: "prompt" as const } };
	/* The store is a durable file like every other here: a rewrite keeps the previous as .bak, an unreadable one throws, an absent one is null. */
	store.write(findings);
	expect(existsSync(join(f.records.handoffs(OWNER), "hd-1", "handoff.json.bak"))).toBe(false);
	store.write({ ...findings, given: { name: "findings", text: "two seams, again" } });
	expect(existsSync(join(f.records.handoffs(OWNER), "hd-1", "handoff.json.bak"))).toBe(true);
	expect(store.read("hd-1")?.body).toBe("two seams, again");
	writeFileSync(join(f.records.handoffs(OWNER), "hd-1", "handoff.json"), "{");
	expect(() => store.read("hd-1")).toThrow();
	expect(store.read("hd-nobody")).toBeNull();
	const carried = store.write(findings);
	await line("traversed", { owner: OWNER, from: "research", to: "build", session: OWNER, at: "2026-09-17T10:05:00.000Z", restore: {}, handoff: carried.id }, "line-1");
	expect(await f.actions.settleInbox(f.tend, f.ctx())).toBe(1);
	let record = (await f.records.read(OWNER))!;
	expect(record.handoffs).toEqual([{ id: "hd-1", edge: { from: "research", to: "build" }, name: "findings", kind: "text", producedBy: OWNER, at: "2026-09-17T10:04:00.000Z", body: "two seams", deliveredTo: { session: OWNER, at: "2026-09-17T10:04:00.000Z", how: "prompt" } }]);
	expect(record.edges[0]!.unhanded).toBeUndefined();

	/* hand from build to review's two occupants, one of whom had already left: late. */
	const handed = store.write({ id: "hd-2", edge: { from: "build", to: "review" }, artefact: { name: "diff", kind: "text", description: "The patch." }, inject: "mail", producedBy: OWNER, at: "2026-09-17T10:06:00.000Z", given: { name: "diff", text: "--- a" }, deliveredTo: { session: SUB, at: "2026-09-17T10:06:00.000Z", how: "mail" } });
	await line("handed", { owner: OWNER, from: "build", to: "review", session: OWNER, handoff: handed.id, recipients: [SUB, "sess-gone"], at: "2026-09-17T10:06:00.000Z" }, "line-2");
	await f.actions.settleInbox(f.tend, f.ctx());
	record = (await f.records.read(OWNER))!;
	expect(record.handoffs!.slice(1)).toEqual([
		{ id: "hd-2", edge: { from: "build", to: "review" }, name: "diff", kind: "text", producedBy: OWNER, at: "2026-09-17T10:06:00.000Z", body: "--- a", deliveredTo: { session: SUB, at: "2026-09-17T10:06:00.000Z", how: "mail" } },
		{ id: "hd-2-2", edge: { from: "build", to: "review" }, name: "diff", kind: "text", producedBy: OWNER, at: "2026-09-17T10:06:00.000Z", body: "--- a", deliveredTo: { session: "sess-gone", at: "2026-09-17T10:06:00.000Z", how: "late" } },
	]);
	/* A steered hand: the ledger says steer for the occupant, late for one who had left; a line with no delivery — an older kit's — read as mail above. */
	const steered = store.write({ id: "hd-2s", edge: { from: "build", to: "review" }, artefact: { name: "diff", kind: "text", description: "The patch." }, inject: "mail", producedBy: OWNER, at: "2026-09-17T10:06:30.000Z", given: { name: "diff", text: "--- b" }, deliveredTo: { session: SUB, at: "2026-09-17T10:06:30.000Z", how: "steer" } });
	await line("handed", { owner: OWNER, from: "build", to: "review", session: OWNER, handoff: steered.id, recipients: [SUB, "sess-gone"], delivery: "steer", at: "2026-09-17T10:06:30.000Z" }, "line-2s");
	await f.actions.settleInbox(f.tend, f.ctx());
	record = (await f.records.read(OWNER))!;
	expect(record.handoffs!.slice(3).map((handoff) => handoff.deliveredTo)).toEqual([
		{ session: SUB, at: "2026-09-17T10:06:30.000Z", how: "steer" },
		{ session: "sess-gone", at: "2026-09-17T10:06:30.000Z", how: "late" },
	]);

	/* The reviewer left before the mail was sent: late. The owner leaves build having handed over: nothing unhanded; the reviewer leaves review, whose edges declare nothing. */
	await line("left", { owner: OWNER, node: "review", session: SUB, at: "2026-09-17T10:05:30.000Z", outcome: "done" }, "line-3");
	await f.actions.settleInbox(f.tend, f.ctx());
	record = (await f.records.read(OWNER))!;
	expect(record.handoffs![1]!.deliveredTo).toEqual({ session: SUB, at: "2026-09-17T10:06:00.000Z", how: "late" });
	await line("left", { owner: OWNER, node: "build", session: OWNER, at: "2026-09-17T10:07:00.000Z" }, "line-4");
	await f.actions.settleInbox(f.tend, f.ctx());
	record = (await f.records.read(OWNER))!;
	expect(record.edges[1]!.unhanded).toBeUndefined();

	/* A second stay in research (from 10:08) leaves by next without the declared findings: the edge says so. */
	await f.actions.enter.run(f.tend, { node: "research" } as never, home(OWNER, SUB));
	await f.records.update(OWNER, (held) => ({ ...held, nodes: held.nodes.map((node) => (node.id === "research" ? { ...node, passed: node.passed.map((entry) => (entry.leftAt === undefined ? { ...entry, enteredAt: "2026-09-17T10:08:00.000Z" } : entry)) } : node)) }));
	await line("traversed", { owner: OWNER, from: "research", to: "build", session: OWNER, at: "2026-09-17T10:09:00.000Z", restore: {} }, "line-5");
	await f.actions.settleInbox(f.tend, f.ctx());
	record = (await f.records.read(OWNER))!;
	expect(record.edges[0]!.unhanded).toEqual([{ session: OWNER, at: "2026-09-17T10:09:00.000Z" }]);
	expect(record.edges[0]!.taken).toHaveLength(2);

	/* A delivery the kit wrote on disk after the ledger linked the entry is synced on the next sweep. */
	const owed = store.write({ id: "hd-3", edge: { from: "research", to: "build" }, artefact, inject: "mail", producedBy: OWNER, at: "2026-09-17T10:10:00.000Z", given: { name: "findings", text: "by mail" }, target: OWNER });
	await line("traversed", { owner: OWNER, from: "build", to: "research", session: OWNER, at: "2026-09-17T10:10:00.000Z", restore: {} }, "line-6");
	await line("traversed", { owner: OWNER, from: "research", to: "build", session: OWNER, at: "2026-09-17T10:11:00.000Z", restore: {}, handoff: owed.id }, "line-7");
	await f.actions.settleInbox(f.tend, f.ctx());
	expect((await f.records.read(OWNER))!.handoffs!.at(-1)).toMatchObject({ id: "hd-3" });
	expect((await f.records.read(OWNER))!.handoffs!.at(-1)!.deliveredTo).toBeUndefined();
	store.deliver("hd-3", { session: OWNER, at: "2026-09-17T10:11:05.000Z", how: "mail" });
	expect(await f.actions.settleInbox(f.tend, f.ctx())).toBe(0);
	expect((await f.records.read(OWNER))!.handoffs!.at(-1)!.deliveredTo).toEqual({ session: OWNER, at: "2026-09-17T10:11:05.000Z", how: "mail" });
});
