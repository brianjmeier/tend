// workflow-node.ts — the kit a node tree is written from (workflows design v3
// §3). Every node `define` writes is a self-contained context directory: the
// kit below is copied in verbatim as `lib/workflow-node.ts`, the Worker's
// machine is re-declared in `lib/node-machine.ts`, and `node.json` carries
// what this node is. The tree imports nothing from the Worker's lib — the
// bundler has no text loader, so the copies live here as source strings, the
// way GCLOUD_AUTH_EXTENSION_SOURCE does. No backticks or dollar-braces inside
// the strings: they are template literals.
import type { MachineDeclaration } from "tend";

/** What one node knows of another: enough for `next` to configure and answer. */
export type NodeSibling = {
	readonly contextId: string;
	readonly title: string;
	readonly prompt: string;
	readonly model?: string;
	readonly thinkingLevel?: string;
	readonly actions: readonly string[];
};

/** `node.json`, as `define` writes it and the kit reads it. */
export type NodeFile = {
	readonly id: string;
	readonly contextId: string;
	readonly title: string;
	readonly prompt: string;
	readonly model?: string;
	readonly thinkingLevel?: string;
	/** The Worker whose node this is, and the context it goes home to. */
	readonly owner: string;
	readonly home: string;
	readonly siblings: Readonly<Record<string, NodeSibling>>;
	/** Workers' request inbox directory, where `traversed` and `left` lines land. */
	readonly inbox: string;
	/** The owner's workflow record, read for what `leave` restores. */
	readonly record: string;
	/** False once promoted: no `next`, no `leave`, no owner to report to. */
	readonly owned: boolean;
};

export const KIT_VERBS: readonly string[] = ["next", "leave", "report"];

/** The inbox line the kit writes when a session moves to a sibling. */
export type TraversedLine = {
	readonly owner: string;
	readonly from: string;
	readonly to: string;
	readonly session: string;
	readonly at: string;
	readonly restore: { readonly model?: string; readonly thinkingLevel?: string };
	readonly revision?: number;
};

/** The inbox line the kit writes when a session goes home. */
export type LeftLine = {
	readonly owner: string;
	readonly node: string;
	readonly session: string;
	readonly outcome?: string;
	readonly at: string;
	readonly revision?: number;
};

export const TRAVERSED = "traversed";
export const LEFT = "left";

/** The tree's `lib/workflow-node.ts`. */
export const WORKFLOW_NODE_KIT_SOURCE = `import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineContext, type ActionProps, type ActionSection, type MachineDeclaration, type Tend } from "tend";

export type NodeSibling = { contextId: string; title: string; prompt: string; model?: string; thinkingLevel?: string; actions: string[] };
export type NodeFile = {
	id: string; contextId: string; title: string; prompt: string; model?: string; thinkingLevel?: string;
	owner: string; home: string; siblings: Record<string, NodeSibling>; inbox: string; record: string; owned: boolean;
};
type Wear = { model?: string; thinkingLevel?: string };
type Handle = Tend<unknown, unknown>;

const KIT_VERBS = ["next", "leave", "report"];

const routeOf = (route: string): { provider: string; modelId: string } => {
	const slash = route.indexOf("/");
	if (slash <= 0) throw new Error("A model is provider/model, like litellm/openai/us/gpt-5.6-sol: " + route);
	return { provider: route.slice(0, slash), modelId: route.slice(slash + 1) };
};

const wear = async (tend: Handle, id: string, worn: Wear): Promise<void> => {
	if (worn.model !== undefined) await tend.sessions.configure({ id, model: routeOf(worn.model) });
	if (worn.thinkingLevel !== undefined) await tend.sessions.configure({ id, thinkingLevel: worn.thinkingLevel });
};

const callerOf = (ctx: ActionProps): string => {
	if (ctx.caller.kind !== "agent") throw new Error("Only the session standing in this node moves through it; Brian moves sessions from Workers.");
	if (!ctx.sessions.some((session) => session.id === ctx.caller.sessionId)) throw new Error("Your session is not in this node.");
	return ctx.caller.sessionId;
};

const revisionOf = (ctx: ActionProps, id: string): number | undefined => ctx.sessions.find((session) => session.id === id)?.conversation?.revision;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** What the stay began with, read off the owner's record; nothing when the record cannot say. */
const restoreOf = (node: NodeFile, session: string): Wear => {
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(node.record, "utf8"));
	} catch {
		return {};
	}
	const workflow = isRecord(parsed) && isRecord(parsed.workflow) ? parsed.workflow : null;
	const nodes = workflow !== null && Array.isArray(workflow.nodes) ? workflow.nodes : [];
	const here = nodes.find((candidate) => isRecord(candidate) && candidate.id === node.id);
	const passed = isRecord(here) && Array.isArray(here.passed) ? here.passed : [];
	const stay = [...passed].reverse().find((entry) => isRecord(entry) && entry.session === session && entry.leftAt === undefined);
	if (!isRecord(stay)) return {};
	return {
		...(typeof stay.model === "string" ? { model: stay.model } : {}),
		...(typeof stay.thinkingLevel === "string" ? { thinkingLevel: stay.thinkingLevel } : {}),
	};
};

/** One line in Workers' inbox (lib/requests' file shape), written whole then renamed into place. */
const mail = (node: NodeFile, kind: "traversed" | "left", input: unknown): string => {
	mkdirSync(node.inbox, { recursive: true });
	const id = node.contextId + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
	const line = { id, kind, from: node.contextId, to: node.home, input, openedAt: new Date().toISOString(), outcome: { state: "pending" } };
	const temporary = join(node.inbox, id + ".json.tmp-" + process.pid);
	writeFileSync(temporary, JSON.stringify(line, null, 2) + "\\n");
	renameSync(temporary, join(node.inbox, id + ".json"));
	return id;
};

const catalogueOf = (sibling: NodeSibling): string[] => [...KIT_VERBS, ...sibling.actions, "delegate", "requestTunnel", "releaseTunnel"];

const siblingsOf = (node: NodeFile): string[] => Object.keys(node.siblings).filter((id) => id !== node.id);

export const defineNode = (node: NodeFile, machine: MachineDeclaration, actions: Record<string, ActionSection<unknown, unknown>> = {}) => {
	const next: ActionSection<unknown, unknown> = {
		description: "Move yourself to a sibling node of this workflow, keeping this conversation. Configures your model and thinking to the node's and answers its prompt, model, thinking and the verbs you hold there — act on that, do not wait for mail. Workers hears of the move and draws it.",
		access: "context",
		input: { node: { type: "string", description: "The sibling node's id, as define named it." } },
		run: async (tend: Handle, input: { node: string }, ctx: ActionProps) => {
			const session = callerOf(ctx);
			const target = node.siblings[input.node];
			if (target === undefined || input.node === node.id) throw new Error('No sibling node "' + input.node + '" here; the nodes are ' + siblingsOf(node).join(", ") + ".");
			const restore = restoreOf(node, session);
			const revision = revisionOf(ctx, session);
			await wear(tend, session, { model: target.model ?? restore.model, thinkingLevel: target.thinkingLevel ?? restore.thinkingLevel });
			try {
				await tend.sessions.move(session, target.contextId);
			} catch (error) {
				await wear(tend, session, { model: node.model ?? restore.model, thinkingLevel: node.thinkingLevel ?? restore.thinkingLevel }).catch(() => undefined);
				throw error;
			}
			mail(node, "traversed", { owner: node.owner, from: node.id, to: input.node, session, at: new Date().toISOString(), restore, ...(revision === undefined ? {} : { revision }) });
			return { node: input.node, title: target.title, prompt: target.prompt, model: target.model ?? restore.model ?? null, thinkingLevel: target.thinkingLevel ?? restore.thinkingLevel ?? null, catalogue: catalogueOf(target) };
		},
	};
	const leave: ActionSection<unknown, unknown> = {
		description: "Go home to Workers with the model and thinking you entered the workflow with, saying in a word or two how this node went (an outcome starting with 'failed' marks the node so). Your Workers verbs return with you.",
		access: "context",
		input: { outcome: { type: "string", optional: true, description: "One line: what this node produced, or why it failed." } },
		run: async (tend: Handle, input: { outcome?: string }, ctx: ActionProps) => {
			const session = callerOf(ctx);
			const restore = restoreOf(node, session);
			const revision = revisionOf(ctx, session);
			await wear(tend, session, restore);
			await tend.sessions.move(session, node.home);
			const outcome = input.outcome?.trim();
			mail(node, "left", { owner: node.owner, node: node.id, session, at: new Date().toISOString(), ...(outcome === undefined || outcome === "" ? {} : { outcome: outcome.slice(0, 200) }), ...(revision === undefined ? {} : { revision }) });
			return { home: node.home, restored: { model: restore.model ?? null, thinkingLevel: restore.thinkingLevel ?? null } };
		},
	};
	const report: ActionSection<unknown, unknown> = {
		description: "One sentence to the Worker that owns this workflow, delivered as mail.",
		access: "context",
		input: { summary: { type: "string", description: "What happened here, in one sentence." } },
		run: async (tend: Handle, input: { summary: string }, ctx: ActionProps) => {
			const session = callerOf(ctx);
			const summary = input.summary.trim();
			if (summary === "") throw new Error("Say what happened, in a sentence.");
			await tend.sessions.send({ id: node.owner, body: "[workflow " + node.id + "] " + session + ": " + summary.slice(0, 2000) });
			return { reported: true };
		},
	};
	return defineContext<unknown, unknown>({
		id: node.contextId,
		title: node.title,
		icon: "shapes",
		machine,
		arrival: {
			run: async (tend: Handle, session: { id: string }) => {
				await wear(tend, session.id, { model: node.model, thinkingLevel: node.thinkingLevel });
				await tend.sessions.send({ id: session.id, body: node.prompt });
			},
		},
		actions: { ...actions, ...(node.owned ? { next, leave, report } : {}) },
	});
};
`;

/** The tree's `tend.context.ts`. */
export const nodeEntrySource = (options: { readonly actions: boolean }): string =>
	[
		'import { defineNode } from "./lib/workflow-node";',
		'import { nodeMachine } from "./lib/node-machine";',
		'import node from "./node.json";',
		...(options.actions ? ['import actions from "./actions";'] : []),
		"",
		`export default defineNode(node, nodeMachine()${options.actions ? ", actions" : ""});`,
		"",
	].join("\n");

/** The tree's default `tend.view.tsx`, read once promoted. */
export const NODE_VIEW_SOURCE = `import { EmptyState, type RegionProps } from "tend/kit";

export default function NodeView({ sessions }: RegionProps) {
	if (sessions.length === 0) return <EmptyState icon="shapes">No session here</EmptyState>;
	return (
		<ul className="px-2 pb-2 pt-1">
			{sessions.map((session) => (
				<li key={session.id} className="py-1 text-sm">{session.displayName}</li>
			))}
		</ul>
	);
}
`;

const TERMINALS: Readonly<Record<string, string>> = { zellij: "zellij()", tmux: "tmux()" };
const SESSION_FILE = "__TEND_SESSION_FILE__";

/** The tree's `lib/node-machine.ts`: the Worker's own machine, terminal and
 *  agent program declared again so a session moves legally (`requireLikeHomes`
 *  reads machine and agent id). The program's command is captured once with a
 *  placeholder session file and replayed with the real one. */
export const nodeMachineSource = (machine: MachineDeclaration): string => {
	const terminal = TERMINALS[machine.terminal.id];
	if (terminal === undefined) throw new Error(`The node kit declares zellij or tmux terminals; this machine's is "${machine.terminal.id}".`);
	const agent = machine.agent;
	if (agent === undefined) throw new Error("A node needs the Worker's agent program; this machine declares none.");
	const command = agent.command({ sessionFile: SESSION_FILE });
	const declaration = machine.transport === "local" ? "local({ terminal: TERMINAL, agent: agent() })" : `ssh({ host: ${JSON.stringify(machine.host)}, terminal: TERMINAL, agent: agent() })`;
	return [
		`import { ${machine.transport}, type AgentProgram, type MachineDeclaration } from "tend";`,
		`import { ${machine.terminal.id} } from "tend/terminals";`,
		"",
		`const SESSION_FILE = ${JSON.stringify(SESSION_FILE)};`,
		`const COMMAND = ${JSON.stringify({ executable: command.executable, args: command.args, ...(command.env === undefined ? {} : { env: command.env }) })};`,
		"const fill = (value: string, sessionFile: string): string => value.split(SESSION_FILE).join(sessionFile);",
		"",
		"const agent = (): AgentProgram => ({",
		`	id: ${JSON.stringify(agent.id)},`,
		"	command: ({ sessionFile }: { sessionFile: string }) => ({",
		"		executable: fill(COMMAND.executable, sessionFile),",
		"		args: COMMAND.args.map((arg) => fill(arg, sessionFile)),",
		'		...("env" in COMMAND && COMMAND.env !== undefined ? { env: Object.fromEntries(Object.entries(COMMAND.env).map(([key, value]) => [key, fill(value, sessionFile)])) } : {}),',
		"	}),",
		"});",
		"",
		`const TERMINAL = ${terminal};`,
		"",
		`export const nodeMachine = (): MachineDeclaration => ${declaration};`,
		"",
	].join("\n");
};

export type NodeTreeFile = { readonly path: string; readonly text: string };

/** Every file of a node tree, in the order `readDraft` will list them. */
export const nodeTreeFiles = (node: NodeFile, machine: MachineDeclaration, actions: string | undefined): NodeTreeFile[] => [
	...(actions === undefined ? [] : [{ path: "actions.ts", text: actions }]),
	{ path: "lib/node-machine.ts", text: nodeMachineSource(machine) },
	{ path: "lib/workflow-node.ts", text: WORKFLOW_NODE_KIT_SOURCE },
	{ path: "node.json", text: `${JSON.stringify(node, null, "\t")}\n` },
	{ path: "tend.context.ts", text: nodeEntrySource({ actions: actions !== undefined }) },
	{ path: "tend.view.tsx", text: NODE_VIEW_SOURCE },
];
