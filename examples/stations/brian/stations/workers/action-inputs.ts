import type { InferActionInput } from "tend";

import { FOLDER_SORTS } from "./folders/worker-folders";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { delegateInput } from "./lib/delegation-inputs";
import { wakeAtInput } from "./lib/session-monitors";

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
	delivery: { type: "string", enum: ["queue", "steer"] as const, description: "How the person's composer meets a running turn: queue after it or steer into it." },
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

export const archiveWorkerInput = {
	by: {
		type: "string",
		enum: ["workerId", "sessionId", "slot", "folder"] as const,
		description:
			"How id names the Worker: workerId — the canonical id delegate returned, resolved through ownership; sessionId — its Tend session id; slot — the roster slot of a Worker that never started, to reclaim the clone its lost delegation prepared; folder — a folder's id, for every Worker filed there.",
	},
	id: { type: "string", description: "The Worker or folder to archive, named the way by says." },
	reach: { type: "string", enum: ["worker", "tree"] as const, description: "worker archives only this Worker; tree archives this Worker and every sub-Worker below it, including frontline Workers in that tree." },
} as const;

export const archiveInput = {
	workers: { type: "array", description: "Workers to archive. Archiving one Worker is a one-item list.", items: { type: "object", properties: archiveWorkerInput } },
} as const;

export const folderInput = { folder: { type: "string", description: "The folder's id, as the folders read answers it." } } as const;

export const workerFilingInput = {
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

export const fileWorkerInput = workerFilingInput;

export const fileWorkersInput = {
	filings: { type: "array", description: "Worker filing changes to apply together, in order.", items: { type: "object", properties: workerFilingInput } },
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

export const newFoldersInput = {
	labels: { type: "array", description: "Folder labels to create or answer together, in order.", items: { type: "string" } },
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
	kind: { type: "string", enum: ["check", "timer"], optional: true, description: 'A check (the default) runs source; a timer wakes you at at and/or everyMinutes.' },
	name: { type: "string", description: "1–40 lowercase letters, digits and hyphens; unique among your monitors." },
	description: { type: "string", optional: true, description: "What it watches, in your own words." },
	at: wakeAtInput.at,
	everyMinutes: wakeAtInput.everyMinutes,
	source: {
		type: "string",
		optional: true,
		description:
			'The TypeScript body of async function check(api), run in an isolate that reaches only api and the language itself: no imports, no URL, URLSearchParams, setTimeout or console. Return { status: "ok" | "alert", summary: string, data? }; summary is clipped to one line and 240 characters, data must serialize to at most 4 KiB. api.run(argv, { cwd?, timeoutMs? }) returns { exitCode, stdout, stderr } through the managed runner (default cwd is your workspace), judged as your own shell call; api.fetch(url, { method?, headers?, body? }) returns { ok, status, statusText, url, headers.get(name), text(), json() }; api.previous is the last { status, summary, data?, at } or undefined; api.now() is epoch milliseconds when the run began; api.log(line) stores the last 20 lines, clipped to 200 characters each. A run is stopped at its timeout and makes at most 128 api calls. Source limit: 8 KiB.',
	},
	timeoutSeconds: { type: "number", optional: true, description: "Whole seconds allowed per run, from 1 to 60." },
	when: {
		type: "string",
		optional: true,
		enum: ["change", "turns-alert", "every-alert", "never"],
		description: "When the monitor fires: on a status change, when the check turns to alert, on every alert, or never.",
	},
	once: { type: "boolean", optional: true, description: "True turns the monitor off after it first fires." },
	then: {
		type: "object",
		optional: true,
		description: 'What firing does: { kind: "mail" } mails you, { kind: "act", action, input } runs an action as you, { kind: "wake", to, body } mails body to another session you may mail and wakes it.',
		properties: {
			kind: { type: "string", enum: ["mail", "act", "wake"] },
			action: {
				type: "string",
				optional: true,
				description: 'For kind "act": an operation you may call, e.g. actions.backlog.update. Not one that asks for confirmation.',
			},
			input: { type: "string", optional: true, description: 'For kind "act": the action\'s input as JSON object text.' },
			to: { type: "string", optional: true, description: 'For kind "wake": the session id to wake: yourself, your supervisor, a sub-Worker of yours, or a Worker under your own supervisor.' },
			body: { type: "string", optional: true, description: 'For kind "wake": what that session reads when the monitor fires.' },
		},
	},
} as const;
export const watchSlackInput = {
	name: { type: "string", description: "The monitor's name: 1–40 lowercase letters, digits and hyphens, for what you are waiting on (beta-thread-reply), not for Slack." },
	link: { type: "string", description: "The link to the Slack message you posted or are waiting under, as Slack copies it: its thread and the channel after it are read. A channel link alone watches the channel." },
	everyMinutes: { type: "number", optional: true, description: "Minutes between Slack reads; default 15." },
	label: { type: "string", optional: true, description: "What the summary calls the conversation, e.g. \"Beta question to Dana and Lee\"." },
} as const;
export const listMonitorsInput = {
	workerId: { type: "string", optional: true, description: "For the user: one Worker's monitors. A Worker lists only its own." },
	includeSource: { type: "boolean", optional: true },
} as const;
export const setMonitorInput = { monitorId: "string", enabled: "boolean" } as const;
export const readSavedCodeInput = { sessionId: "string" } as const;
export const monitorIdInput = { monitorId: "string" } as const;

export const workerBoardsInput = {
	workerId: { type: "string", description: "The Worker whose boards to read: its session id, slot or workerId." },
} as const;

export const renameWorkerInput = {
	workerId: { type: "string", description: "The Worker to rename: its session id, slot or workerId." },
	name: { type: "string", description: "Its new name." },
} as const;
