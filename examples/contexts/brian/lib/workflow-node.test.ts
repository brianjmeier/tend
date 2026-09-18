import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { local, ssh, type ActionProps, type ContextConfig, type Tend } from "tend";
import { zellij } from "tend/terminals";

import { readDraft } from "./context-replacement";
import { devboxPi } from "./devbox-agent";
import { requests } from "./requests";
import { nodeMachineSource, nodeTreeFiles, type NodeFile } from "./workflow-node";
import { nodeContextId, workflowRecords, type WorkflowRecord } from "./workflow-record";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-workflow-node-")); temps.push(path); return path; };

/* The tree imports `tend` and `tend/terminals` the way a context does; here,
   outside the daemon's bundler, those names are pointed at the SDK's source. */
const SDK = join(import.meta.dir, "../../../../packages/tend/src");
const resolvable = (text: string): string => text.replace(/from "tend"/g, `from "${join(SDK, "index.ts")}"`).replace(/from "tend\/terminals"/g, `from "${join(SDK, "terminals.ts")}"`);

const owner = "sess-owner";
const machine = local({ terminal: zellij(), agent: devboxPi() });
const nodeFile = (id: string, over: Partial<NodeFile>, root: string): NodeFile => ({
	id,
	contextId: nodeContextId(owner, id),
	title: id === "research" ? "Research" : "Build",
	prompt: `Standing brief for ${id}.`,
	owner,
	home: "workers",
	siblings: {
		research: { contextId: nodeContextId(owner, "research"), title: "Research", prompt: "Standing brief for research.", model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high", actions: [] },
		build: { contextId: nodeContextId(owner, "build"), title: "Build", prompt: "Standing brief for build.", actions: ["runTests"] },
	},
	edges: [],
	inbox: join(root, "requests", "workers"),
	record: join(root, "workflows", `${owner}.json`),
	handoffs: join(root, "workflows", owner, "handoffs"),
	owned: true,
	...over,
});

const writeTree = (directory: string, node: NodeFile, actions?: string): void => {
	for (const file of nodeTreeFiles(node, machine, actions)) {
		mkdirSync(dirname(join(directory, file.path)), { recursive: true });
		writeFileSync(join(directory, file.path), file.path.endsWith(".ts") ? resolvable(file.text) : file.text);
	}
};

const fakeTend = () => {
	const calls: { verb: string; input: unknown }[] = [];
	const tend = {
		sessions: {
			configure: async (input: unknown) => { calls.push({ verb: "configure", input }); },
			move: async (id: string, contextId: string) => { calls.push({ verb: "move", input: { id, contextId } }); },
			send: async (input: unknown) => { calls.push({ verb: "send", input }); },
			revive: async (id: string) => { calls.push({ verb: "revive", input: id }); },
			prompt: async (input: unknown) => { calls.push({ verb: "prompt", input }); },
		},
	} as unknown as Tend<unknown, unknown>;
	return { tend, calls };
};

const inNode = (contextId: string, session: string): ActionProps => ({
	machine: "local", id: contextId, title: "Research", caller: { kind: "agent", sessionId: session },
	sessions: [{ id: session, machine: "local", displayName: "worker:1 · thing", alive: true, conversation: { program: "devbox-pi", status: "running", revision: 7, epoch: 1, pendingRequests: 0 } }],
});

test("a node tree passes the draft fence, declares the Worker's machine and agent id, and its kit is the tree's own", async () => {
	const root = temp();
	const directory = join(root, "workflows", owner, "research");
	const node = nodeFile("research", { model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high" }, root);
	for (const file of nodeTreeFiles(node, machine, undefined)) {
		mkdirSync(dirname(join(directory, file.path)), { recursive: true });
		writeFileSync(join(directory, file.path), file.text);
	}
	const draft = await readDraft(directory);
	expect(draft.manifest.files.map((file) => file.path)).toEqual(["lib/node-machine.ts", "lib/workflow-node.ts", "node.json", "tend.context.ts", "tend.view.tsx"]);
	expect(readFileSync(join(directory, "tend.context.ts"), "utf8")).not.toContain("actions");
	const machineSource = readFileSync(join(directory, "lib/node-machine.ts"), "utf8");
	expect(machineSource).toContain('id: "devbox-pi"');
	expect(machineSource).toContain("local({ terminal: TERMINAL, agent: agent() })");
	expect(nodeMachineSource(ssh({ host: "dev-example", terminal: zellij(), agent: devboxPi() }))).toContain('ssh({ host: "dev-example", terminal: TERMINAL, agent: agent() })');
	expect(() => nodeMachineSource(local({ terminal: zellij() }))).toThrow("declares none");
	expect(readFileSync(join(directory, "lib/workflow-node.ts"), "utf8")).not.toMatch(/from "\.\.\//);
	expect(JSON.parse(readFileSync(join(directory, "node.json"), "utf8"))).toEqual(node);
	const withActions = nodeTreeFiles(node, machine, "export default {\n\trunTests: {},\n};\n");
	expect(withActions[0]).toMatchObject({ path: "actions.ts" });
	expect(withActions.find((file) => file.path === "tend.context.ts")?.text).toContain("defineNode(node, nodeMachine(), actions)");
});

test("the kit's tree builds as a context; next wears the sibling's model and moves, leave restores the entry model and goes home, both append lines to Workers' inbox; report mails the owner; a promoted tree keeps none of them", async () => {
	const root = temp();
	const research = nodeFile("research", { model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high" }, root);
	const directory = join(root, "workflows", owner, "research");
	writeTree(directory, research);
	const records = workflowRecords({ root: join(root, "workflows") });
	const record: WorkflowRecord = {
		owner, board: "plan", edges: [],
		nodes: [
			{ id: "research", contextId: research.contextId, title: "Research", directory, shape: "b1", prompt: research.prompt, model: research.model!, thinkingLevel: "high", actions: [], digest: "d", activated: null, occupants: [owner], passed: [{ session: owner, model: "anthropic/claude-opus-5", thinkingLevel: "medium", enteredAt: "t0", messageRevisionAt: { entered: 1 } }] },
			{ id: "build", contextId: nodeContextId(owner, "build"), title: "Build", directory: join(root, "workflows", owner, "build"), shape: "b2", prompt: "Standing brief for build.", actions: ["runTests"], digest: "d", activated: null, occupants: [], passed: [] },
		],
	};
	await records.write(record);
	const { default: config } = (await import(join(directory, "tend.context.ts"))) as { default: ContextConfig };
	expect(config.id).toBe(research.contextId);
	expect(config.title).toBe("Research");
	expect(config.machine.transport).toBe("local");
	expect(config.machine.agent?.id).toBe("devbox-pi");
	expect(config.machine.agent?.command({ sessionFile: "/tmp/s.jsonl" }).args).toEqual(devboxPi().command({ sessionFile: "/tmp/s.jsonl" }).args);
	expect(Object.keys(config.actions ?? {}).sort()).toEqual(["hand", "leave", "next", "report"]);
	expect(config.loop).toBeUndefined();

	const { tend, calls } = fakeTend();
	const ctx = inNode(research.contextId, owner);
	const you: ActionProps = { ...ctx, caller: { kind: "user" } };
	await expect(config.actions!.next!.run(tend, { node: "build" } as never, you)).rejects.toThrow("Only the session standing in this node");
	await expect(config.actions!.next!.run(tend, { node: "research" } as never, ctx)).rejects.toThrow('No sibling node "research"');
	await expect(config.actions!.next!.run(tend, { node: "review" } as never, ctx)).rejects.toThrow("the nodes are build");

	await config.arrival!.run(tend, ctx.sessions[0]!, ctx);
	expect(calls).toEqual([
		{ verb: "configure", input: { id: owner, model: { provider: "litellm", modelId: "openai/us/gpt-5.6-sol" } } },
		{ verb: "configure", input: { id: owner, thinkingLevel: "high" } },
		{ verb: "send", input: { id: owner, body: "Standing brief for research." } },
	]);
	calls.splice(0);

	const next = (await config.actions!.next!.run(tend, { node: "build" } as never, ctx)) as Record<string, unknown>;
	expect(next).toEqual({ node: "build", title: "Build", prompt: "Standing brief for build.", model: "anthropic/claude-opus-5", thinkingLevel: "medium", catalogue: ["next", "leave", "report", "hand", "runTests", "delegate", "requestTunnel", "releaseTunnel"] });
	expect(calls).toEqual([
		{ verb: "configure", input: { id: owner, model: { provider: "anthropic", modelId: "claude-opus-5" } } },
		{ verb: "configure", input: { id: owner, thinkingLevel: "medium" } },
		{ verb: "move", input: { id: owner, contextId: nodeContextId(owner, "build") } },
	]);
	const inbox = requests("workers", { root: join(root, "requests") });
	const traversed = inbox.pending<Record<string, unknown>>("traversed");
	expect(traversed).toHaveLength(1);
	expect(traversed[0]!.from).toBe(research.contextId);
	expect(traversed[0]!.input).toMatchObject({ owner, from: "research", to: "build", session: owner, restore: { model: "anthropic/claude-opus-5", thinkingLevel: "medium" }, revision: 7 });
	expect(readdirSync(join(root, "requests", "workers")).every((name) => name.endsWith(".json"))).toBe(true);
	calls.splice(0);

	const leftHome = await config.actions!.leave!.run(tend, { outcome: "  found the seam  " } as never, ctx);
	expect(leftHome).toEqual({ home: "workers", restored: { model: "anthropic/claude-opus-5", thinkingLevel: "medium" } });
	expect(calls).toEqual([
		{ verb: "configure", input: { id: owner, model: { provider: "anthropic", modelId: "claude-opus-5" } } },
		{ verb: "configure", input: { id: owner, thinkingLevel: "medium" } },
		{ verb: "move", input: { id: owner, contextId: "workers" } },
	]);
	const gone = inbox.pending<Record<string, unknown>>("left");
	expect(gone).toHaveLength(1);
	expect(gone[0]!.input).toMatchObject({ owner, node: "research", session: owner, outcome: "found the seam", revision: 7 });
	calls.splice(0);

	await expect(config.actions!.report!.run(tend, { summary: "  " } as never, ctx)).rejects.toThrow("Say what happened");
	await config.actions!.report!.run(tend, { summary: "Two seams found." } as never, ctx);
	expect(calls).toEqual([{ verb: "send", input: { id: owner, body: `[workflow research] ${owner}: Two seams found.` } }]);

	/* A move the daemon refuses puts the model back before the refusal is heard. */
	const refusing = fakeTend();
	refusing.tend.sessions.move = async () => { throw new Error("no such context"); };
	await expect(config.actions!.next!.run(refusing.tend, { node: "build" } as never, ctx)).rejects.toThrow("no such context");
	expect(refusing.calls.filter((call) => call.verb === "configure").map((call) => call.input)).toEqual([
		{ id: owner, model: { provider: "anthropic", modelId: "claude-opus-5" } },
		{ id: owner, thinkingLevel: "medium" },
		{ id: owner, model: { provider: "litellm", modelId: "openai/us/gpt-5.6-sol" } },
		{ id: owner, thinkingLevel: "high" },
	]);

	const promoted = join(root, "workflows", owner, "research-promoted");
	writeTree(promoted, { ...research, contextId: "pr-research", owned: false });
	const { default: standing } = (await import(join(promoted, "tend.context.ts"))) as { default: ContextConfig };
	expect(standing.id).toBe("pr-research");
	expect(Object.keys(standing.actions ?? {})).toEqual([]);
});

/* ————— the handoff (v4 §1, R3.1–3, R3.11) ————— */

const REVIEWER = "sess-rev";
const planned = (root: string, over: Partial<NodeFile> = {}): NodeFile => ({
	...nodeFile("research", { model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high" }, root),
	siblings: {
		research: { contextId: nodeContextId(owner, "research"), title: "Research", prompt: "Standing brief for research.", actions: [], produces: [{ name: "findings", kind: "text", description: "The seams, one line each." }, { name: "notes", kind: "text", description: "Side notes." }] },
		build: { contextId: nodeContextId(owner, "build"), title: "Build", prompt: "Standing brief for build.", actions: [], produces: [{ name: "diff", kind: "file", description: "The patch." }] },
		review: { contextId: nodeContextId(owner, "review"), title: "Review", prompt: "Standing brief for review.", actions: [] },
	},
	edges: [
		{ from: "research", to: "build", via: "move", handoff: { name: "findings", inject: "prompt" } },
		{ from: "research", to: "review", via: "send", handoff: { name: "notes", inject: "mail" } },
		{ from: "build", to: "review", via: "spawn", handoff: { name: "diff", inject: "workspace", path: ".tend/handoff/diff.patch" } },
	],
	...over,
});
const plannedRecord = (root: string, node: NodeFile, occupants: Record<string, string[]>): WorkflowRecord => ({
	owner, board: "plan", edges: node.edges.map((edge) => ({ from: edge.from, to: edge.to, shape: `${edge.from}-${edge.to}`, drawn: "board" as const, taken: [], via: edge.via, ...(edge.handoff === undefined ? {} : { handoff: edge.handoff }) })),
	nodes: Object.entries(node.siblings).map(([id, sibling]) => ({
		id, contextId: sibling.contextId, title: sibling.title, directory: join(root, "workflows", owner, id), shape: `b-${id}`, prompt: sibling.prompt, actions: [], digest: "d", activated: null,
		...(sibling.produces === undefined ? {} : { produces: sibling.produces }),
		occupants: occupants[id] ?? [], passed: (occupants[id] ?? []).map((session) => ({ session, model: "anthropic/claude-opus-5", thinkingLevel: "medium", enteredAt: "t0", messageRevisionAt: { entered: 1 } })),
	})),
});
const loadTree = async (directory: string): Promise<ContextConfig> => ((await import(join(directory, "tend.context.ts"))) as { default: ContextConfig }).default;
const storedIn = (root: string) => {
	const handoffs = join(root, "workflows", owner, "handoffs");
	const ids = () => readdirSync(handoffs).sort();
	return { handoffs, ids, read: (id: string) => JSON.parse(readFileSync(join(handoffs, id, "handoff.json"), "utf8")) as Record<string, unknown> };
};

test("next on an edge that declares a handoff: refused without one or with an undeclared name, by the sentence; given, the artefact is stored under the owner's handoffs BEFORE the move, the traversed line carries its id, the answer's prompt carries the fenced section, and a refused move takes the store back", async () => {
	const root = temp();
	const research = planned(root);
	const directory = join(root, "workflows", owner, "research");
	writeTree(directory, research);
	await workflowRecords({ root: join(root, "workflows") }).write(plannedRecord(root, research, { research: [owner] }));
	const config = await loadTree(directory);
	const { tend, calls } = fakeTend();
	const ctx = inNode(research.contextId, owner);
	const store = storedIn(root);

	await expect(config.actions!.next!.run(tend, { node: "build" } as never, ctx)).rejects.toThrow('edge research → build hands over "findings"; pass handoff: { name: "findings", text } (or paths for a file).');
	await expect(config.actions!.next!.run(tend, { node: "build", handoff: { name: "notes", text: "x" } } as never, ctx)).rejects.toThrow('edge research → build declares no handoff "notes"; it hands over "findings".');
	await expect(config.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", paths: ["/etc/hosts"] } } as never, ctx)).rejects.toThrow('handoff "findings" is a text: pass text.');
	await expect(config.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", text: "x".repeat(8001) } } as never, ctx)).rejects.toThrow("a text hands over at most 8000");
	expect(calls.filter((call) => call.verb === "move")).toEqual([]);

	/* The move sees the store already written. */
	let storedAtMove: string[] = [];
	tend.sessions.move = async (id: string, contextId: string) => { storedAtMove = store.ids(); calls.push({ verb: "move", input: { id, contextId } }); };
	const answer = (await config.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", text: "  two seams: the parser and the writer  " } } as never, ctx)) as { prompt: string; handoff: string };
	expect(storedAtMove).toEqual([answer.handoff]);
	expect(answer.prompt).toBe('Standing brief for build.\n\n<handoff name="findings" from="research">\nThe seams, one line each.\ntwo seams: the parser and the writer\n</handoff>');
	expect(readFileSync(join(store.handoffs, answer.handoff, "body.txt"), "utf8")).toBe("two seams: the parser and the writer");
	expect(store.read(answer.handoff)).toMatchObject({ id: answer.handoff, edge: { from: "research", to: "build" }, name: "findings", kind: "text", inject: "prompt", producedBy: owner, target: owner, body: "two seams: the parser and the writer", deliveredTo: { session: owner, how: "prompt" } });
	const inbox = requests("workers", { root: join(root, "requests") });
	expect(inbox.pending<Record<string, unknown>>("traversed")[0]!.input).toMatchObject({ from: "research", to: "build", handoff: answer.handoff });

	/* A move the daemon refuses: nothing stored stands. */
	tend.sessions.move = async () => { throw new Error("no such context"); };
	await expect(config.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", text: "again" } } as never, ctx)).rejects.toThrow("no such context");
	expect(store.ids()).toEqual([answer.handoff]);
});

test("inject mail: next answers the bare prompt and the target's arrival sends the prompt, then the section, once — delivered as mail on the store; a move with no handoff arrives with the prompt alone", async () => {
	const root = temp();
	const research = planned(root, { edges: [{ from: "research", to: "build", via: "move", handoff: { name: "findings", inject: "mail" } }] });
	const build = planned(root, { ...research, id: "build", contextId: nodeContextId(owner, "build"), title: "Build", prompt: "Standing brief for build.", model: undefined, thinkingLevel: undefined });
	writeTree(join(root, "workflows", owner, "research"), research);
	writeTree(join(root, "workflows", owner, "build"), build);
	await workflowRecords({ root: join(root, "workflows") }).write(plannedRecord(root, research, { research: [owner] }));
	const researchTree = await loadTree(join(root, "workflows", owner, "research"));
	const buildTree = await loadTree(join(root, "workflows", owner, "build"));
	const { tend, calls } = fakeTend();
	const store = storedIn(root);

	const answer = (await researchTree.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", text: "the seams" } } as never, inNode(research.contextId, owner))) as { prompt: string; handoff: string };
	expect(answer.prompt).toBe("Standing brief for build.");
	expect(store.read(answer.handoff)).not.toHaveProperty("deliveredTo");
	calls.splice(0);
	const arriving = inNode(build.contextId, owner);
	await buildTree.arrival!.run(tend, arriving.sessions[0]!, arriving);
	expect(calls.filter((call) => call.verb === "send").map((call) => (call.input as { body: string }).body)).toEqual([
		"Standing brief for build.",
		'<handoff name="findings" from="research">\nThe seams, one line each.\nthe seams\n</handoff>',
	]);
	expect(store.read(answer.handoff)).toMatchObject({ deliveredTo: { session: owner, how: "mail" } });
	calls.splice(0);
	await buildTree.arrival!.run(tend, arriving.sessions[0]!, arriving);
	expect(calls.filter((call) => call.verb === "send")).toHaveLength(1);
	/* Another session arriving in build is owed nothing. */
	const other = inNode(build.contextId, "sess-other");
	calls.splice(0);
	await buildTree.arrival!.run(tend, other.sessions[0]!, other);
	expect(calls.filter((call) => call.verb === "send")).toHaveLength(1);
});

test("hand names its delivery every time — none or an unknown one is refused with both choices and nothing is stored or sent; queue mails the section under [handoff <name> · <from> → <to>] to every occupant of the target, steer revives each occupant then prompts it with mode steer — a resting occupant's revive is real, a live one's the daemon's no-op — and the handed line is written after; the store and the handed line carry the choice; refused when nobody stands there, when the edge declares no such handoff, and for a non-sibling; report keeps its [workflow <node>] header; leave stores a declared artefact without traversing and refuses an unknown name", async () => {
	const root = temp();
	const research = planned(root);
	const directory = join(root, "workflows", owner, "research");
	writeTree(directory, research);
	const records = workflowRecords({ root: join(root, "workflows") });
	await records.write(plannedRecord(root, research, { research: [owner], review: [REVIEWER, "sess-rev-2"] }));
	const config = await loadTree(directory);
	const { tend, calls } = fakeTend();
	const ctx = inNode(research.contextId, owner);
	const store = storedIn(root);
	const inbox = requests("workers", { root: join(root, "requests") });

	expect((config.actions!.hand!.input as Record<string, { enum?: string[]; description: string }>).delivery).toMatchObject({ enum: ["queue", "steer"] });
	expect((config.actions!.hand!.input as Record<string, { description: string }>).delivery!.description).toContain("no default");
	for (const delivery of [undefined, "mail", "prompt"]) {
		await expect(config.actions!.hand!.run(tend, { to: "review", handoff: { name: "notes", text: "x" }, delivery } as never, ctx)).rejects.toThrow('Choose the delivery: "queue" (mail, read at the recipient\'s next turn boundary or on waking — reports, answers, findings) or "steer" (interrupts the running turn after its current tool call — only to stop or redirect work in flight). There is no default.');
	}
	expect(calls).toEqual([]);
	expect(existsSync(store.handoffs)).toBe(false);
	await expect(config.actions!.hand!.run(tend, { to: "build", handoff: { name: "notes", text: "x" }, delivery: "queue" } as never, ctx)).rejects.toThrow('edge research → build declares no handoff "notes"; it hands over "findings".');
	await expect(config.actions!.hand!.run(tend, { to: "nowhere", handoff: { name: "notes", text: "x" }, delivery: "queue" } as never, ctx)).rejects.toThrow('No sibling node "nowhere"');
	const handed = (await config.actions!.hand!.run(tend, { to: "review", handoff: { name: "notes", text: "watch the parser" }, delivery: "queue" } as never, ctx)) as { handed: string; recipients: string[]; delivery: string };
	expect(handed.recipients).toEqual([REVIEWER, "sess-rev-2"]);
	expect(handed.delivery).toBe("queue");
	const body = '[handoff notes · research → review]\n<handoff name="notes" from="research">\nSide notes.\nwatch the parser\n</handoff>';
	expect(calls).toEqual([{ verb: "send", input: { id: REVIEWER, body } }, { verb: "send", input: { id: "sess-rev-2", body } }]);
	expect(store.read(handed.handed)).toMatchObject({ edge: { from: "research", to: "review" }, name: "notes", inject: "mail", deliveredTo: { session: REVIEWER, how: "mail" } });
	expect(inbox.pending<Record<string, unknown>>("handed")[0]!.input).toMatchObject({ owner, from: "research", to: "review", session: owner, handoff: handed.handed, recipients: [REVIEWER, "sess-rev-2"], delivery: "queue" });
	calls.splice(0);

	/* Steer: the same words interrupt the occupants' running turns — revive first, as lib/message-delivery does, then the daemon's steer, never a follow-up — and the ledger says so. */
	const steered = (await config.actions!.hand!.run(tend, { to: "review", handoff: { name: "notes", text: "stop: the parser moved" }, delivery: "steer" } as never, ctx)) as { handed: string; delivery: string };
	const steeredBody = '[handoff notes · research → review]\n<handoff name="notes" from="research">\nSide notes.\nstop: the parser moved\n</handoff>';
	expect(calls).toEqual([
		{ verb: "revive", input: REVIEWER },
		{ verb: "prompt", input: { id: REVIEWER, message: steeredBody, mode: "steer" } },
		{ verb: "revive", input: "sess-rev-2" },
		{ verb: "prompt", input: { id: "sess-rev-2", message: steeredBody, mode: "steer" } },
	]);
	expect(store.read(steered.handed)).toMatchObject({ deliveredTo: { session: REVIEWER, how: "steer" } });
	const handedLines = inbox.pending<Record<string, unknown>>("handed").map((line) => line.input);
	expect(handedLines).toHaveLength(2);
	expect(handedLines.find((line) => line.handoff === steered.handed)).toMatchObject({ delivery: "steer", recipients: [REVIEWER, "sess-rev-2"] });
	calls.splice(0);

	/* A resting occupant: the daemon refuses a prompt to it until it is revived, and hand still lands the words and writes its line. */
	const revived = new Set<string>();
	const resting = {
		sessions: {
			revive: async (id: string) => { revived.add(id); },
			prompt: async (input: { id: string }) => {
				if (!revived.has(input.id)) throw new Error("The session is not running.");
				calls.push({ verb: "prompt", input });
			},
		},
	} as unknown as Tend<unknown, unknown>;
	const woken = (await config.actions!.hand!.run(resting, { to: "review", handoff: { name: "notes", text: "stop: the parser moved" }, delivery: "steer" } as never, ctx)) as { handed: string };
	expect(revived).toEqual(new Set([REVIEWER, "sess-rev-2"]));
	expect(calls.map((call) => (call.input as { id: string }).id)).toEqual([REVIEWER, "sess-rev-2"]);
	expect(inbox.pending<Record<string, unknown>>("handed").map((line) => line.input).find((line) => line.handoff === woken.handed)).toMatchObject({ delivery: "steer" });
	calls.splice(0);

	await records.update(owner, (held) => ({ ...held, nodes: held.nodes.map((node) => (node.id === "review" ? { ...node, occupants: [] } : node)) }));
	await expect(config.actions!.hand!.run(tend, { to: "review", handoff: { name: "notes", text: "x" }, delivery: "queue" } as never, ctx)).rejects.toThrow("hand needs a standing session in review — enter one or delegate into it first, or redefine the edge as spawn.");
	expect(calls).toEqual([]);

	await config.actions!.report!.run(tend, { summary: "Two seams found." } as never, ctx);
	expect(calls).toEqual([{ verb: "send", input: { id: owner, body: `[workflow research] ${owner}: Two seams found.` } }]);
	calls.splice(0);

	await expect(config.actions!.leave!.run(tend, { handoff: { name: "diff", text: "x" } } as never, ctx)).rejects.toThrow('no edge from research hands over "diff"; its edges declare "findings" → build, "notes" → review.');
	const gone = (await config.actions!.leave!.run(tend, { outcome: "done", handoff: { name: "findings", text: "stored for a later spawn" } } as never, ctx)) as { handoff: string };
	expect(store.read(gone.handoff)).toMatchObject({ edge: { from: "research", to: "build" }, name: "findings", body: "stored for a later spawn", producedBy: owner });
	expect(store.read(gone.handoff)).not.toHaveProperty("target");
	expect(inbox.pending<Record<string, unknown>>("left")[0]!.input).toMatchObject({ node: "research", outcome: "done", handoff: gone.handoff });
});

test("files: one file wants exactly one absolute path that exists, at most 32 and 1 MiB; the copy lands under files/, and the ninth on an edge drops the oldest", async () => {
	const root = temp();
	const build = planned(root, { id: "build", contextId: nodeContextId(owner, "build"), title: "Build", prompt: "Standing brief for build.", model: undefined, thinkingLevel: undefined });
	const directory = join(root, "workflows", owner, "build");
	writeTree(directory, build);
	await workflowRecords({ root: join(root, "workflows") }).write(plannedRecord(root, build, { build: [owner], review: [REVIEWER] }));
	const config = await loadTree(directory);
	const { tend } = fakeTend();
	const ctx = inNode(build.contextId, owner);
	const store = storedIn(root);
	const patch = join(root, "diff.patch");
	writeFileSync(patch, "--- a\n+++ b\n");
	const leaving = (given: unknown) => config.actions!.leave!.run(tend, { handoff: given } as never, ctx);
	await expect(leaving({ name: "diff", text: "x" })).rejects.toThrow('handoff "diff" is a file: pass paths.');
	await expect(leaving({ name: "diff", paths: [patch, patch] })).rejects.toThrow('handoff "diff" is one file; 2 paths were given.');
	await expect(leaving({ name: "diff", paths: ["diff.patch"] })).rejects.toThrow('handoff path "diff.patch" is not absolute.');
	await expect(leaving({ name: "diff", paths: [join(root, "missing.patch")] })).rejects.toThrow("is not a file");
	const big = join(root, "big.patch");
	writeFileSync(big, Buffer.alloc(1024 * 1024 + 1));
	await expect(leaving({ name: "diff", paths: [big] })).rejects.toThrow("at most 1048576 flow");
	for (let round = 0; round < 9; round += 1) {
		writeFileSync(patch, `round ${round}\n`);
		await leaving({ name: "diff", paths: [patch] });
	}
	const ids = store.ids();
	expect(ids).toHaveLength(8);
	expect(readFileSync(join(store.handoffs, ids[ids.length - 1]!, "files", "diff.patch"), "utf8")).toBe("round 8\n");
	expect(store.read(ids[0]!)).toMatchObject({ kind: "file", paths: ["diff.patch"], path: ".tend/handoff/diff.patch", inject: "workspace" });
});
