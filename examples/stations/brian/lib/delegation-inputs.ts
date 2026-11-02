import type { InferActionInput } from "tend";

import { opt } from "./decode";
import type { WorkspaceChoice } from "./delegation-admission";
import type { WorkflowProfile } from "./workflow-profile";


export const delegateInput = (profile: WorkflowProfile) =>
	({
		role: {
			type: "string",
			enum: ["frontline", "background"],
			description:
				"Choose explicitly: frontline creates a durable top-level sibling; background creates a bounded child grouped under the Worker that delegates it.",
		},
		goal: {
			type: "string",
			description: "The single goal this Worker owns, in its own words.",
		},
		program: {
			type: "string",
			optional: true,
			description: "Run this Worker on an exact program offered by Workers, such as pi, claude-code, opencode, or codex. A program selected by the user's New worker intake takes precedence.",
		},
		model: {
			type: "string",
			optional: true,
			description:
				"Run this Worker on an exact model value admitted by its selected program and this profile. Use models for choices; routed models look like provider/model, while some programs offer bare aliases. Defaults to the program's own model. If the model you were asked for is not offered, ask the person which to use instead; never pick a different one yourself.",
		},
		thinkingLevel: {
			type: "string",
			optional: true,
			description:
				"Run this Worker at an explicit reasoning level, such as xhigh. Defaults to the model profile's own level.",
		},
		interactive: {
			type: "boolean",
			optional: true,
			description:
				"Start this Worker with no brief: the program opens waiting and the goal is spoken in the conversation. An agent delegating real work should not.",
		},
		link: {
			type: "object",
			optional: true,
			description:
				"Link the new Worker to a shape on a board at spawn (delegate from a shape): the shape becomes its card the moment the session exists.",
			properties: {
				session: {
					type: "string",
					optional: true,
					description: "The conversation whose board holds the shape.",
				},
				board: { type: "string" },
				shape: { type: "string" },
			},
		},
		node: {
			type: "string",
			optional: true,
			description: "A node of your workflow to start the Worker in (background only): it starts on the node's program, model and effort unless you name others, and moves into the node the moment its session lands. From Workers, only a node an edge from \"orchestrator\" reaches; from inside a node, only one a spawn edge from your node reaches (a move edge is taken with next).",
		},
		handoff: {
			type: "object",
			optional: true,
			description: "With node, from inside another node: the artefact the arrow between them carries — { name, text } for a text, { name, paths } for files (absolute paths).",
			properties: {
				name: { type: "string" },
				text: { type: "string", optional: true },
				paths: { type: "array", optional: true, items: { type: "string" } },
			},
		},
		refs: {
			type: "array",
			optional: true,
			description:
				"What the Worker is on — a ticket, a PR — worn as chips from the start: [{kind, id, url?}], at most eight. Never a project: a Worker wears its ticket's project, or its parent's.",
			items: { type: "object", properties: { kind: "string", id: "string", url: { type: "string", optional: true } } },
		},
		workspace: {
			type: "object",
			optional: true,
			description:
				"Conversation with no checkout, or a private isolated shallow clone. With no managed repository, an omitted choice opens a conversation; otherwise it defaults to a fresh clone of the profile's default repository.",
			properties: {
				mode: { type: "string", enum: ["conversation", "isolated"] },
				repository: {
					type: "string",
					...(profile.repositories.allowed.length === 0 ? {} : { enum: [...profile.repositories.allowed] }),
					optional: true,
					description: "Repository to work in. May be omitted only when exactly one is managed.",
				},
				branch: {
					type: "string",
					optional: true,
					description: "Remote branch to work from. A background Worker defaults to its supervisor's branch, else main.",
				},
			},
		},
	}) as const;


export const modelsInput = {
	program: { type: "string", optional: true, description: "Discover routes for this program. Defaults to the selected start program, then the station's declared program." },
	sessionId: { type: "string", optional: true, description: "Read this live conversation's catalog; its program must match the requested program." },
} as const;
export const workerIdInput = {
	workerId: {
		type: "string",
		description:
			"Canonical workerId returned by delegate or inspect (legacy session ids also accepted for recovery actions).",
	},
} as const;

export const inspectInput = {
	workerId: {
		type: "string",
		optional: true,
		description: "Canonical Worker id returned by delegate.",
	},
	slot: {
		type: "string",
		optional: true,
		description: "Inspect one accepted Worker by its durable roster slot.",
	},
	sessionId: {
		type: "string",
		optional: true,
		description: "Inspect one Worker by its Tend session id.",
	},
	root: {
		type: "string",
		optional: true,
		description: "Inspect one tree in brief: a line per Worker not archived, and how many are archived.",
	},
	ticket: {
		type: "string",
		optional: true,
		description: "Inspect the Workers that work this ticket, by its id: THE-4335.",
	},
	page: {
		type: "string",
		optional: true,
		description: "The roster in brief answers a page of Workers at a time; pass the `next` it answered to read the following page.",
	},
	self: {
		type: "boolean",
		optional: true,
		description: "Inspect yourself: your own Worker record, with the supervisor session you report to (null when nobody delegated you).",
	},
} as const;

export const stopTreeInput = {
	root: {
		type: "string",
		description: "The root identity of the Worker tree whose background work should stop.",
	},
} as const;


export type DelegateInput = InferActionInput<ReturnType<typeof delegateInput>>;

export const workspaceChoice = (
	workspace: DelegateInput["workspace"],
): WorkspaceChoice | undefined => {
	if (workspace === undefined) return undefined;
	if (workspace.mode === "conversation") {
		if (workspace.repository !== undefined || workspace.branch !== undefined) {
			throw new Error("A conversation-only Worker cannot name a repository or branch.");
		}
		return { mode: "conversation" };
	}
	return {
				mode: workspace.mode,
				...opt("repository", workspace.repository),
				...opt("branch", workspace.branch),
	};
};
