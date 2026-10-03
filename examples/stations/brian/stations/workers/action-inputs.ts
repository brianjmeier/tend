import type { InferActionInput } from "tend";

import { FOLDER_SORTS } from "./folders/worker-folders";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { delegateInput } from "./lib/delegation-inputs";

export { delegateInput, inspectInput, modelsInput, stopTreeInput, workerIdInput, workspaceChoice, type DelegateInput } from "./lib/delegation-inputs";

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
	requestId: { type: "string", optional: true, description: "The person's stable delivery id; retry the same words with the same id after an uncertain answer." },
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
	workerId: { type: "string", description: "The Worker's session." },
	words: { type: "string", description: "What the person typed while the Worker started or its first message was being sent." },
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
