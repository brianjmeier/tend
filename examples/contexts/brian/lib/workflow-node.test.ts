import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
	inbox: join(root, "requests", "workers"),
	record: join(root, "workflows", `${owner}.json`),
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
	expect(Object.keys(config.actions ?? {}).sort()).toEqual(["leave", "next", "report"]);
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
	expect(next).toEqual({ node: "build", title: "Build", prompt: "Standing brief for build.", model: "anthropic/claude-opus-5", thinkingLevel: "medium", catalogue: ["next", "leave", "report", "runTests", "delegate", "requestTunnel", "releaseTunnel"] });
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
