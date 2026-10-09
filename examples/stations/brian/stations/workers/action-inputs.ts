import type { InferActionInput } from "tend";

import { FOLDER_SORTS } from "./folders/worker-folders";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { delegateInput } from "./lib/delegation-inputs";

export { delegateInput, inspectInput, modelsInput, stopTreeInput, workerIdInput, workspaceChoice, type DelegateInput } from "./lib/delegation-inputs";


export const workerTranscriptInput = {
	workerId: { type: "string", description: "The exact Worker session whose transcript this page reads." },
	read: { type: "string", enum: ["recent", "older", "newer", "content"] as const, optional: true },
	cursor: { type: "string", optional: true, description: "The older or newer page cursor." },
	contentId: { type: "string", optional: true, description: "The content id for an exact oversized item read." },
	offset: { type: "number", optional: true, description: "Byte offset in an exact content read." },
} as const;

export const replyToWorkerInput = {
	workerId: { type: "string", description: "The Worker session being answered." },
	text: { type: "string", description: "The reply to the Worker." },
	requestId: { type: "string", optional: true, description: "The person's stable delivery id; retry the same words with the same id after an uncertain answer." },
	attachments: { type: "array", optional: true, description: "Files already uploaded by the person's composer.", items: { type: "object", properties: { type: { type: "string", enum: ["file"] as const }, machine: "string", id: "string", name: "string", mimeType: "string", sizeBytes: "number" } } },
	delivery: { type: "string", enum: ["queue", "steer"] as const, optional: true, description: "How the person's composer meets a running turn: queue after it or steer into it." },
} as const;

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


export const addMonitorInput = {
	name: { type: "string", description: "1–40 lowercase letters, digits and hyphens; unique among your monitors." },
	description: { type: "string", optional: true, description: "What it watches, in your own words." },
	source: {
		type: "string",
		description:
			'The TypeScript body of async function check(api); no imports. Return { status: "ok" | "alert", summary: string, data? }; summary is clipped to one line and 240 characters, data must serialize to at most 4 KiB. api.run(argv, { cwd?, timeoutMs? }) returns { exitCode, stdout, stderr } through the managed runner (default cwd is your workspace); api.fetch(input, init?) is bounded by the monitor timeout; api.previous is the last { status, summary, data?, at } or undefined; api.signal aborts at timeout; api.now() returns epoch milliseconds; api.log(line) stores the last 20 lines, clipped to 200 characters each. Source limit: 8 KiB.',
	},
	timeoutSeconds: { type: "number", description: "Whole seconds allowed per run, from 1 to 60." },
	then: {
		type: "object",
		description:
			'What happens on a run: { kind: "mail", notify } mails you, or { kind: "act", action, input, fires } runs an action as you when the check alerts.',
		properties: {
			kind: { type: "string", enum: ["mail", "act"] },
			notify: {
				type: "string",
				enum: ["change", "alert", "never"],
				optional: true,
				description: 'For kind "mail": mail you on a status change, on every alert, or never.',
			},
			action: {
				type: "string",
				optional: true,
				description: 'For kind "act": an operation you may call, e.g. actions.backlog.update. Not one that asks for confirmation.',
			},
			input: { type: "string", optional: true, description: 'For kind "act": the action\'s input as JSON object text.' },
			fires: {
				type: "string",
				enum: ["once", "on-each-alert"],
				optional: true,
				description: 'For kind "act": once (the monitor then turns off), or each time the check turns to alert.',
			},
		},
	},
} as const;
export const watchSlackInput = {
	name: { type: "string", description: "The monitor's name: 1–40 lowercase letters, digits and hyphens, for what you are waiting on (beta-thread-reply), not for Slack." },
	channel: { type: "string", description: "The Slack channel id, from the message link: …/archives/C0123456789/p1700000000123456 → C0123456789." },
	thread: { type: "string", optional: true, description: "The thread's root ts: p1700000000123456 → 1700000000.123456. The channel after it is read too. Omit to watch only the channel." },
	everyMinutes: { type: "number", optional: true, description: "Minutes between Slack reads; default 15." },
	label: { type: "string", optional: true, description: "What the summary calls the conversation, e.g. \"Beta question to Dana and Lee\"." },
} as const;
export const listMonitorsInput = {
	workerId: { type: "string", optional: true, description: "For the user: one Worker's monitors. A Worker lists only its own." },
	includeSource: { type: "boolean", optional: true },
} as const;
export const setMonitorInput = { monitorId: "string", enabled: "boolean" } as const;
export const monitorIdInput = { monitorId: "string" } as const;

export const workerBoardsInput = {
	workerId: { type: "string", description: "The Worker whose boards to read: its session id, slot or workerId." },
} as const;

export const renameWorkerInput = {
	workerId: { type: "string", description: "The Worker to rename: its session id, slot or workerId." },
	name: { type: "string", description: "Its new name." },
} as const;
