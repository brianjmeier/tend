import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { local, ssh, type ActionProps, type StationConfig, type Tend } from "tend";
import { zellij } from "tend/terminals";

import { readDraft } from "../replacement/station-replacement";
import { agentInShell, LITELLM_MODEL_DISCOVERY_SHA256 } from "../lib/shell-agent";
import { requestTestKit } from "tend/testing";
import { NODE_STEER_REFUSAL, nodeMachineSource, nodeTreeFiles, type NodeFile } from "./workflow-node";
import { nodeStationId, workflowRecords, type WorkflowRecord } from "./workflow-record";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-workflow-node-")); temps.push(path); return path; };

/* The tree imports `tend`, `tend/terminals` and `tend/agents` the way a
   station does; here, outside the daemon's bundler, those names are pointed at
   the SDK's source. */
const SDK = join(import.meta.dir, "../../../../../../packages/tend/src");
const resolvable = (text: string): string => text.replace(/from "tend"/g, `from "${join(SDK, "index.ts")}"`).replace(/from "tend\/terminals"/g, `from "${join(SDK, "terminals.ts")}"`).replace(/from "tend\/agents"/g, `from "${join(SDK, "agents.ts")}"`);

const owner = "sess-owner";
const machine = local({ terminal: zellij(), agent: agentInShell("nix develop --command") });
const prepared = { "litellm-models.js": `/prepared/${LITELLM_MODEL_DISCOVERY_SHA256}-litellm-models.js` };
const nodeFile = (id: string, over: Partial<NodeFile>, root: string): NodeFile => ({
	id,
	stationId: nodeStationId(owner, id),
	title: id === "research" ? "Research" : "Build",
	prompt: `Standing brief for ${id}.`,
	owner,
	home: "workers",
	siblings: {
		research: { stationId: nodeStationId(owner, "research"), title: "Research", prompt: "Standing brief for research.", model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high", actions: [] },
		build: { stationId: nodeStationId(owner, "build"), title: "Build", prompt: "Standing brief for build.", actions: ["runTests"] },
	},
	edges: [],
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
	/* The daemon's requests: the node opens its lines to Workers through the verb. */
	const kit = requestTestKit({ stations: ["workers"] });
	const tend = {
		requests: kit.handle(nodeStationId(owner, "research")),
		sessions: {
			configure: async (input: unknown) => { calls.push({ verb: "configure", input }); },
			move: async (id: string, stationId: string) => { calls.push({ verb: "move", input: { id, stationId } }); },
			send: async (input: unknown) => { calls.push({ verb: "send", input }); },
			revive: async (id: string) => { calls.push({ verb: "revive", input: id }); },
			prompt: async (input: unknown) => { calls.push({ verb: "prompt", input }); },
		},
	} as unknown as Tend<unknown, unknown>;
	/** The lines waiting for Workers, as its next pass reads them. */
	const lines = (kind: string) => kit.props("workers").requests.filter((request) => request.kind === kind);
	return { tend, calls, lines };
};

const inNode = (stationId: string, session: string): ActionProps => ({
	machine: "local", id: stationId, title: "Research", caller: { kind: "agent", sessionId: session },
	sessions: [{ id: session, machine: "local", displayName: "worker:1 · thing", alive: true, conversation: { program: "pi", status: "running", revision: 7, epoch: 1, pendingRequests: 0 } }], requests: [], asked: [],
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
	expect(draft.manifest.files.map((file) => file.path)).toEqual(["lib/node-machine.ts", "lib/workflow-node.ts", "node.json", "tend.station.ts", "tend.view.tsx"]);
	expect(readFileSync(join(directory, "tend.station.ts"), "utf8")).not.toContain("actions");
	const machineSource = readFileSync(join(directory, "lib/node-machine.ts"), "utf8");
	expect(machineSource).toContain('id: "pi"');
	expect(machineSource).toContain("transport: piTransport()");
	expect(machineSource).toContain(LITELLM_MODEL_DISCOVERY_SHA256);
	expect(machineSource).toContain("files: FILES");
	expect(machineSource).toContain("local({ terminal: TERMINAL, agent: agent() })");
	expect(nodeMachineSource(ssh({ host: "dev-example", terminal: zellij(), agent: agentInShell("nix develop --command") }))).toContain('ssh({ host: "dev-example", terminal: TERMINAL, agent: agent() })');
	expect(() => nodeMachineSource(local({ terminal: zellij() }))).toThrow("declares none");
	expect(readFileSync(join(directory, "lib/workflow-node.ts"), "utf8")).not.toMatch(/from "\.\.\//);
	expect(JSON.parse(readFileSync(join(directory, "node.json"), "utf8"))).toEqual(node);
	const withActions = nodeTreeFiles(node, machine, "export default {\n\trunTests: {},\n};\n");
	expect(withActions[0]).toMatchObject({ path: "actions.ts" });
	expect(withActions.find((file) => file.path === "tend.station.ts")?.text).toContain("defineNode(node, nodeMachine(), actions)");
});

test("the kit's tree builds as a station; next wears the sibling's model and moves, leave restores the entry model and goes home, both append lines to Workers' inbox; report mails the owner; a promoted tree keeps none of them", async () => {
	const root = temp();
	const research = nodeFile("research", { model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high" }, root);
	const directory = join(root, "workflows", owner, "research");
	writeTree(directory, research);
	const records = workflowRecords({ root: join(root, "workflows") });
	const record: WorkflowRecord = {
		owner, board: "plan", edges: [],
		nodes: [
			{ id: "research", stationId: research.stationId, title: "Research", directory, shape: "b1", prompt: research.prompt, model: research.model!, thinkingLevel: "high", actions: [], digest: "d", activated: null, occupants: [owner], passed: [{ session: owner, model: "anthropic/claude-opus-5", thinkingLevel: "medium", enteredAt: "t0", messageRevisionAt: { entered: 1 } }] },
			{ id: "build", stationId: nodeStationId(owner, "build"), title: "Build", directory: join(root, "workflows", owner, "build"), shape: "b2", prompt: "Standing brief for build.", actions: ["runTests"], digest: "d", activated: null, occupants: [], passed: [] },
		],
	};
	await records.write(record);
	const { default: config } = (await import(join(directory, "tend.station.ts"))) as { default: StationConfig };
	expect(config.id).toBe(research.stationId);
	expect(config.title).toBe("Research");
	expect(config.machine.transport).toBe("local");
	expect(config.machine.agent?.id).toBe("pi");
	expect(config.machine.agent?.files).toEqual(machine.agent?.files);
	const launch = { stateDir: "/tmp/state", files: prepared };
	expect(config.machine.agent?.command(launch).args).toEqual(agentInShell("nix develop --command").command(launch).args);
	const resumed = { stateDir: "/tmp/state", files: prepared, resume: { sessionFile: "/elsewhere/session-fork-7.jsonl" } };
	expect(config.machine.agent?.command(resumed).args).toEqual(agentInShell("nix develop --command").command(resumed).args);
	expect(() => config.machine.agent?.command({ stateDir: "/tmp/state", files: { "litellm-models.js": "/prepared/old-litellm-models.js" } })).toThrow(/outdated|prepared/);
	expect(Object.keys(config.actions ?? {}).sort()).toEqual(["hand", "leave", "next", "report"]);
	expect(config.loop).toBeUndefined();

	const { tend, calls, lines } = fakeTend();
	const ctx = inNode(research.stationId, owner);
	const [reach] = await config.sessionCapabilities!.forSession(ctx.sessions[0]!, ctx);
	expect(reach?.operations).toContain(`actions.${research.stationId}.next`);
	expect(reach?.operations).toContain("actions.workers.delegate");
	expect(reach?.operations).not.toContain("sessions.send");
	const you: ActionProps = { ...ctx, caller: { kind: "user" } };
	await expect(config.actions!.next!.run(tend, { node: "build" } as never, you)).rejects.toThrow("Only the session standing in this node");
	await expect(config.actions!.next!.run(tend, { node: "research" } as never, ctx)).rejects.toThrow('No sibling node "research"');
	await expect(config.actions!.next!.run(tend, { node: "review" } as never, ctx)).rejects.toThrow("the nodes are build");

	await config.arrival!.run(tend, ctx.sessions[0]!, ctx);
	expect(calls).toEqual([
		{ verb: "configure", input: { id: owner, setting: "model", value: "litellm/openai/us/gpt-5.6-sol" } },
		{ verb: "configure", input: { id: owner, setting: "effort", value: "high" } },
		{ verb: "send", input: { id: owner, body: "Standing brief for research." } },
	]);
	calls.splice(0);

	const next = (await config.actions!.next!.run(tend, { node: "build" } as never, ctx)) as Record<string, unknown>;
	expect(next).toEqual({ node: "build", title: "Build", prompt: "Standing brief for build.", model: "anthropic/claude-opus-5", thinkingLevel: "medium", catalogue: ["next", "leave", "report", "hand", "runTests", "delegate", "requestTunnel", "releaseTunnel"] });
	expect(calls).toEqual([
		{ verb: "configure", input: { id: owner, setting: "model", value: "anthropic/claude-opus-5" } },
		{ verb: "configure", input: { id: owner, setting: "effort", value: "medium" } },
		{ verb: "move", input: { id: owner, stationId: nodeStationId(owner, "build") } },
	]);
	const traversed = lines("traversed");
	expect(traversed).toHaveLength(1);
	expect(traversed[0]!.from).toEqual({ kind: "station", stationId: research.stationId });
	expect(traversed[0]!.input).toMatchObject({ owner, from: "research", to: "build", session: owner, restore: { model: "anthropic/claude-opus-5", thinkingLevel: "medium" }, revision: 7 });
	/* The daemon holds the line; nothing is written under the state root. */
	expect(existsSync(join(root, "requests"))).toBe(false);
	calls.splice(0);

	const leftHome = await config.actions!.leave!.run(tend, { outcome: "  found the seam  " } as never, ctx);
	expect(leftHome).toEqual({ home: "workers", restored: { model: "anthropic/claude-opus-5", thinkingLevel: "medium" } });
	expect(calls).toEqual([
		{ verb: "configure", input: { id: owner, setting: "model", value: "anthropic/claude-opus-5" } },
		{ verb: "configure", input: { id: owner, setting: "effort", value: "medium" } },
		{ verb: "move", input: { id: owner, stationId: "workers" } },
	]);
	const gone = lines("left");
	expect(gone).toHaveLength(1);
	expect(gone[0]!.input).toMatchObject({ owner, node: "research", session: owner, outcome: "found the seam", revision: 7 });
	calls.splice(0);

	await expect(config.actions!.report!.run(tend, { summary: "  " } as never, ctx)).rejects.toThrow("Say what happened");
	await config.actions!.report!.run(tend, { summary: "Two seams found." } as never, ctx);
	expect(calls).toEqual([{ verb: "send", input: { id: owner, body: `[workflow research] ${owner}: Two seams found.` } }]);

	/* A move the daemon refuses puts the model back before the refusal is heard. */
	const refusing = fakeTend();
	refusing.tend.sessions.move = async () => { throw new Error("no such station"); };
	await expect(config.actions!.next!.run(refusing.tend, { node: "build" } as never, ctx)).rejects.toThrow("no such station");
	expect(refusing.calls.filter((call) => call.verb === "configure").map((call) => call.input)).toEqual([
		{ id: owner, setting: "model", value: "anthropic/claude-opus-5" },
		{ id: owner, setting: "effort", value: "medium" },
		{ id: owner, setting: "model", value: "litellm/openai/us/gpt-5.6-sol" },
		{ id: owner, setting: "effort", value: "high" },
	]);

	const promoted = join(root, "workflows", owner, "research-promoted");
	writeTree(promoted, { ...research, stationId: "pr-research", owned: false });
	const { default: standing } = (await import(join(promoted, "tend.station.ts"))) as { default: StationConfig };
	expect(standing.id).toBe("pr-research");
	expect(Object.keys(standing.actions ?? {})).toEqual([]);
	expect(await standing.sessionCapabilities!.forSession(ctx.sessions[0]!, ctx)).toEqual([]);
});

/* ————— the handoff (v4 §1, R3.1–3, R3.11) ————— */

const REVIEWER = "sess-rev";
const planned = (root: string, over: Partial<NodeFile> = {}): NodeFile => ({
	...nodeFile("research", { model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high" }, root),
	siblings: {
		research: { stationId: nodeStationId(owner, "research"), title: "Research", prompt: "Standing brief for research.", actions: [], produces: [{ name: "findings", kind: "text", description: "The seams, one line each." }, { name: "notes", kind: "text", description: "Side notes." }] },
		build: { stationId: nodeStationId(owner, "build"), title: "Build", prompt: "Standing brief for build.", actions: [], produces: [{ name: "diff", kind: "file", description: "The patch." }] },
		review: { stationId: nodeStationId(owner, "review"), title: "Review", prompt: "Standing brief for review.", actions: [] },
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
		id, stationId: sibling.stationId, title: sibling.title, directory: join(root, "workflows", owner, id), shape: `b-${id}`, prompt: sibling.prompt, actions: [], digest: "d", activated: null,
		...(sibling.produces === undefined ? {} : { produces: sibling.produces }),
		occupants: occupants[id] ?? [], passed: (occupants[id] ?? []).map((session) => ({ session, model: "anthropic/claude-opus-5", thinkingLevel: "medium", enteredAt: "t0", messageRevisionAt: { entered: 1 } })),
	})),
});
const loadTree = async (directory: string): Promise<StationConfig> => ((await import(join(directory, "tend.station.ts"))) as { default: StationConfig }).default;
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
	const { tend, calls, lines } = fakeTend();
	const ctx = inNode(research.stationId, owner);
	const store = storedIn(root);

	await expect(config.actions!.next!.run(tend, { node: "build" } as never, ctx)).rejects.toThrow('edge research → build hands over "findings"; pass handoff: { name: "findings", text } (or paths for a file).');
	await expect(config.actions!.next!.run(tend, { node: "build", handoff: { name: "notes", text: "x" } } as never, ctx)).rejects.toThrow('edge research → build declares no handoff "notes"; it hands over "findings".');
	await expect(config.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", paths: ["/etc/hosts"] } } as never, ctx)).rejects.toThrow('handoff "findings" is a text: pass text.');
	await expect(config.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", text: "x".repeat(8001) } } as never, ctx)).rejects.toThrow("a text hands over at most 8000");
	expect(calls.filter((call) => call.verb === "move")).toEqual([]);

	/* The move sees the store already written. */
	let storedAtMove: string[] = [];
	tend.sessions.move = async (id: string, stationId: string) => { storedAtMove = store.ids(); calls.push({ verb: "move", input: { id, stationId } }); };
	const answer = (await config.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", text: "  two seams: the parser and the writer  " } } as never, ctx)) as { prompt: string; handoff: string };
	expect(storedAtMove).toEqual([answer.handoff]);
	expect(answer.prompt).toBe('Standing brief for build.\n\n<handoff name="findings" from="research">\nThe seams, one line each.\ntwo seams: the parser and the writer\n</handoff>');
	expect(readFileSync(join(store.handoffs, answer.handoff, "body.txt"), "utf8")).toBe("two seams: the parser and the writer");
	expect(store.read(answer.handoff)).toMatchObject({ id: answer.handoff, edge: { from: "research", to: "build" }, name: "findings", kind: "text", inject: "prompt", producedBy: owner, target: owner, body: "two seams: the parser and the writer", deliveredTo: { session: owner, how: "prompt" } });
	expect(lines("traversed")[0]!.input).toMatchObject({ from: "research", to: "build", handoff: answer.handoff });

	/* A move the daemon refuses: nothing stored stands. */
	tend.sessions.move = async () => { throw new Error("no such station"); };
	await expect(config.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", text: "again" } } as never, ctx)).rejects.toThrow("no such station");
	expect(store.ids()).toEqual([answer.handoff]);
});

test("inject mail: next answers the bare prompt and the target's arrival sends the prompt, then the section, once — delivered as mail on the store; a move with no handoff arrives with the prompt alone", async () => {
	const root = temp();
	const research = planned(root, { edges: [{ from: "research", to: "build", via: "move", handoff: { name: "findings", inject: "mail" } }] });
	const build = planned(root, { ...research, id: "build", stationId: nodeStationId(owner, "build"), title: "Build", prompt: "Standing brief for build.", model: undefined, thinkingLevel: undefined });
	writeTree(join(root, "workflows", owner, "research"), research);
	writeTree(join(root, "workflows", owner, "build"), build);
	await workflowRecords({ root: join(root, "workflows") }).write(plannedRecord(root, research, { research: [owner] }));
	const researchTree = await loadTree(join(root, "workflows", owner, "research"));
	const buildTree = await loadTree(join(root, "workflows", owner, "build"));
	const { tend, calls } = fakeTend();
	const store = storedIn(root);

	const answer = (await researchTree.actions!.next!.run(tend, { node: "build", handoff: { name: "findings", text: "the seams" } } as never, inNode(research.stationId, owner))) as { prompt: string; handoff: string };
	expect(answer.prompt).toBe("Standing brief for build.");
	expect(store.read(answer.handoff)).not.toHaveProperty("deliveredTo");
	calls.splice(0);
	const arriving = inNode(build.stationId, owner);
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
	const other = inNode(build.stationId, "sess-other");
	calls.splice(0);
	await buildTree.arrival!.run(tend, other.sessions[0]!, other);
	expect(calls.filter((call) => call.verb === "send")).toHaveLength(1);
});

test("hand names its delivery every time — none or an unknown one is refused with both choices and nothing is stored or sent; queue mails the section under [handoff <name> · <from> → <to>] to every occupant of the target and the handed line is written after, the store marked delivered once the sends landed; steer is refused before anything is stored, with the reason that a prompt does not cross node stations and queue is the choice; a refused send leaves the store unmarked and no line; refused when nobody stands there, when the edge declares no such handoff, and for a non-sibling; report keeps its [workflow <node>] header; leave stores a declared artefact without traversing and refuses an unknown name", async () => {
	const root = temp();
	const research = planned(root);
	const directory = join(root, "workflows", owner, "research");
	writeTree(directory, research);
	const records = workflowRecords({ root: join(root, "workflows") });
	await records.write(plannedRecord(root, research, { research: [owner], review: [REVIEWER, "sess-rev-2"] }));
	const config = await loadTree(directory);
	const { tend, calls, lines } = fakeTend();
	const ctx = inNode(research.stationId, owner);
	const store = storedIn(root);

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
	expect(lines("handed")[0]!.input).toMatchObject({ owner, from: "research", to: "review", session: owner, handoff: handed.handed, recipients: [REVIEWER, "sess-rev-2"], delivery: "queue" });
	calls.splice(0);

	/* Steer: a sibling's occupant is another station's session and the daemon prompts only its own, so the kit refuses it before anything is stored or sent, naming queue; the input's description says so where the agent reads. */
	expect((config.actions!.hand!.input as Record<string, { description: string }>).delivery!.description).toContain(NODE_STEER_REFUSAL);
	await expect(config.actions!.hand!.run(tend, { to: "review", handoff: { name: "notes", text: "stop: the parser moved" }, delivery: "steer" } as never, ctx)).rejects.toThrow(NODE_STEER_REFUSAL);
	expect(calls).toEqual([]);
	expect(store.ids()).toEqual([handed.handed]);
	expect(lines("handed")).toHaveLength(1);

	/* A send the daemon refuses leaves the handoff stored but never marked delivered, and no handed line. */
	const refusing = { sessions: { send: async () => { throw new Error("The session does not exist."); } } } as unknown as Tend<unknown, unknown>;
	await expect(config.actions!.hand!.run(refusing, { to: "review", handoff: { name: "notes", text: "x" }, delivery: "queue" } as never, ctx)).rejects.toThrow("The session does not exist.");
	const undelivered = store.ids().find((id) => id !== handed.handed)!;
	expect(store.read(undelivered).deliveredTo).toBeUndefined();
	expect(lines("handed")).toHaveLength(1);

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
	expect(lines("left")[0]!.input).toMatchObject({ node: "research", outcome: "done", handoff: gone.handoff });
});

test("files: one file wants exactly one absolute path that exists, at most 32 and 1 MiB; the copy lands under files/, and the ninth on an edge drops the oldest", async () => {
	const root = temp();
	const build = planned(root, { id: "build", stationId: nodeStationId(owner, "build"), title: "Build", prompt: "Standing brief for build.", model: undefined, thinkingLevel: undefined });
	const directory = join(root, "workflows", owner, "build");
	writeTree(directory, build);
	await workflowRecords({ root: join(root, "workflows") }).write(plannedRecord(root, build, { build: [owner], review: [REVIEWER] }));
	const config = await loadTree(directory);
	const { tend } = fakeTend();
	const ctx = inNode(build.stationId, owner);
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
