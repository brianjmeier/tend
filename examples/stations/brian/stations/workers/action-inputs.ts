import type { InferActionInput } from "tend";

import type { WorkspaceChoice } from "./controller";
import { opt } from "./lib/decode";
import { FOLDER_SORTS } from "./folders/worker-folders";
import type { WorkflowProfile } from "./lib/workflow-profile";

/* What each of the Workers verbs takes — the schemas the daemon shows an
   agent and validates its input against (station.ts mounts them). */

export const workerTranscriptInput = {
	workerId: { type: "string", description: "The exact Worker session whose transcript this page reads." },
	read: { type: "string", enum: ["recent", "older", "newer", "content"] as const, optional: true },
	cursor: { type: "string", optional: true, description: "The older or newer page cursor." },
	contentId: { type: "string", optional: true, description: "The content id for an exact oversized item read." },
	offset: { type: "number", optional: true, description: "Byte offset in an exact content read." },
} as const;

export const replyToWorkerInput = {
	workerId: { type: "string", description: "The Worker session being answered; a double is confined to its one granted Worker." },
	claimId: { type: "string", optional: true, description: "For a double: the Day claim being answered; retry with the same id and words." },
	text: { type: "string", description: "The reply to the Worker." },
	expectedInputRevision: { type: "number", optional: true, description: "For a double's timed default: send only if this Worker has received no newer person input." },
	attachments: { type: "array", optional: true, description: "Files already uploaded by the person's composer; doubles cannot attach files.", items: { type: "object", properties: { type: { type: "string", enum: ["file"] as const }, machine: "string", id: "string", name: "string", mimeType: "string", sizeBytes: "number" } } },
	mode: { type: "string", optional: true, description: "A delivery mode chosen by the person's composer, such as the program's declared steer or follow-up mode; doubles cannot choose one." },
} as const;

/** The file actions' shared input (backend-contract.md): the whole identity. */
export const fileReference = { sessionId: "string", machine: "string", root: "string", path: "string" } as const;
export const filesReadInput = {
	...fileReference,
	expectedRootPath: { type: "string", optional: true, description: "Refuse if the configured root no longer resolves to this canonical path." },
	expectedRevision: { type: "string", optional: true, description: "Refuse if the bytes read no longer have this SHA-256 revision." },
} as const;
export const revealInput = {
	root: { type: "string", optional: true, description: "Omit: your own workspace." },
	path: { type: "string", description: "The file, relative to your workspace root." },
	startLine: { type: "number", optional: true },
	startColumn: { type: "number", optional: true },
	endLine: { type: "number", optional: true },
	endColumn: { type: "number", optional: true },
	note: { type: "string", optional: true, description: "A short note in your own words; it wears the hand on the desk." },
	revision: { type: "string", optional: true, description: "The saved revision you read, when you know it." },
} as const;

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
				"Run this Worker on an exact model value admitted by its selected program and this profile. Use models for choices; routed models look like provider/model, while some programs offer bare aliases. Defaults to the program's own model.",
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
			description: "A node of your workflow to start the Worker in (background only): it starts on the node's program, model and effort unless you name others, and moves into the node the moment its session lands. See the worker-workflows skill.",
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
				"What the Worker is on — a ticket, a PR — worn as chips from the start: [{kind, id, url?}], at most eight.",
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
					description: "Remote branch to work from. Defaults to main.",
				},
			},
		},
	}) as const;

/** A New worker draft (lib/worker-drafts): started before its first word. */
export const prestartInput = (profile: WorkflowProfile) => {
	const { workspace, link } = delegateInput(profile);
	return {
		requestId: { type: "string", description: "The draft's own id: asking again with it answers the same draft." },
		workspace,
		link,
	} as const;
};

export const draftInput = { slot: { type: "string", description: "The draft's slot." } } as const;
export const draftWordsInput = {
	workerId: { type: "string", description: "The draft's session." },
	words: { type: "string", description: "What the person typed before the session stood." },
} as const;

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
		description: "Inspect every Worker in one tree.",
	},
	self: {
		type: "boolean",
		optional: true,
		description: "Inspect yourself: your own Worker record, with the supervisor session you report to (null when nobody delegated you).",
	},
} as const;

export const doneInput = {
	summary: { type: "string", description: "What was done, in one sentence: what landed and where." },
	pr: { type: "number", optional: true, description: "Your pull request's number, when the work is on one." },
} as const;

/* Brian, 2026-10-01: no all-optional input — ⌘K ran it bare. One required
   name: how it names the Worker, and the id. */
export const archiveInput = {
	by: {
		type: "string",
		enum: ["workerId", "sessionId", "slot"] as const,
		description:
			"How id names the Worker: workerId — the canonical id delegate returned, resolved through ownership; sessionId — its Tend session id; slot — the roster slot of a Worker that never started, to reclaim the clone its lost delegation prepared.",
	},
	id: { type: "string", description: "The Worker to archive, named the way by says." },
} as const;

export type ArchiveName = { workerId: string } | { sessionId: string } | { slot: string };

const ARCHIVE_NAMES: Record<InferActionInput<typeof archiveInput>["by"], (id: string) => ArchiveName> = {
	workerId: (workerId) => ({ workerId }),
	sessionId: (sessionId) => ({ sessionId }),
	slot: (slot) => ({ slot }),
};

/** The one name an archive's input carries, in the shape the controller reads. */
export const archiveNameOf = (input: InferActionInput<typeof archiveInput>): ArchiveName => ARCHIVE_NAMES[input.by](input.id);

export const folderInput = { folder: { type: "string", description: "The folder's id, as the folders read answers it." } } as const;

export const fileWorkerInput = {
	workerId: {
		type: "string",
		description: "The Worker to file: its roster slot, or its Tend session id.",
	},
	folder: {
		type: "string",
		optional: true,
		description:
			"The folder's id. Omit (or send null) to take the Worker back to Unfiled.",
	},
	before: {
		type: "string",
		optional: true,
		description:
			"Put it above this Worker inside the folder; omit for no particular place. Naming a place puts the folder on Manual order.",
	},
} as const;

export const groupWorkersInput = {
	by: {
		type: "string",
		description: "How the page groups its Workers — its own vocabulary (state, folder, branch, machine, none). The sidebar follows it.",
	},
} as const;

export const newFolderInput = {
	label: { type: "string", description: "What the folder is called. An existing folder of that name is answered instead of a second one." },
} as const;

export const renameFolderInput = { ...folderInput, label: { type: "string" } } as const;

export const orderFoldersInput = {
	folders: { type: "array", items: { type: "string" }, description: "Folder ids, in the order their plates should stand." },
} as const;

export const sortFolderInput = {
	folder: {
		type: "string",
		optional: true,
		description: "The folder's id. Omit to set the order every folder keeps.",
	},
	by: { type: "string", enum: [...FOLDER_SORTS], description: "The order a folder keeps." },
} as const;

export const deleteInput = {
	workerId: { type: "string", description: "The Worker to delete, by its slot or its session id." },
	confirmed: { type: "boolean", description: "True once the person confirmed: the record and its clone go, local work included." },
} as const;

export const proposalInput = { id: { type: "string", description: "The proposal's id, as Day named it." } } as const;

export const stopTreeInput = {
	root: {
		type: "string",
		description: "The root identity of the Worker tree whose background work should stop.",
	},
} as const;

/* ————— monitors (docs/worker-monitors.md): the four actions' inputs ————— */
export const addMonitorInput = {
	name: { type: "string", description: "1–40 lowercase letters, digits and hyphens; unique among your monitors." },
	description: { type: "string", optional: true, description: "What it watches, in your own words." },
	source: {
		type: "string",
		description:
			'The body of async function check(api), in TypeScript, returning { status: "ok" | "alert", summary, data? }. No imports; api.run, api.fetch, api.previous, api.signal, api.log.',
	},
	timeoutSeconds: { type: "number", optional: true, description: "Per run; default 20, at most 60." },
	notify: {
		type: "string",
		enum: ["change", "alert", "never"],
		optional: true,
		description: "When to mail you: on a status change (default), on every alert, or never.",
	},
} as const;
export const listMonitorsInput = {
	workerId: { type: "string", optional: true, description: "For the user: one Worker's monitors. A Worker lists only its own." },
	includeSource: { type: "boolean", optional: true },
} as const;
export const setMonitorInput = { monitorId: "string", enabled: "boolean" } as const;
export const monitorIdInput = { monitorId: "string" } as const;

/** The delegate verb's input as the daemon hands it in. */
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
