import type { ProviderRetry } from "./provider-retry";
import type { AgentLaunchPreview } from "tend";
import type { ManagedRepository } from "./managed-workspaces";
import type { WorkerResult } from "./worker-diagnostics";


export type WorkerRole = "frontline" | "background";

export type WorkerOrigin =
	| { kind: "user" }
	| { kind: "session"; sessionId: string }
	| { kind: "station"; stationId: string; goal: string };

export type WorkerWorkspace =
	| { mode: "conversation" }
	| { mode: "shared"; cwd: string }
	| { mode: "isolated"; cwd: string; repository: string; branch: string }
	| { mode: "inherited"; cwd: string; repository: string; branch: string; clone: { namespace: string; slot: string } }
	| { mode: "foreign" };

export const branchOf = (workspace: object | undefined): string | null =>
	workspace !== undefined && "branch" in workspace && typeof workspace.branch === "string" ? workspace.branch : null;

export type WorkerLaunchWorkspace =
	| { mode: "conversation" }
	| {
			mode: "shared" | "isolated";
			repository?: ManagedRepository;
			branch?: string;
	  }
	| { mode: "attached"; cwd: string };

export type WorkerLaunchLink = { session?: string; board: string; shape: string };

export type WorkerLaunchRef = { kind: string; id: string; url?: string; target?: { station: string; desk: string } };

export type WorkerLaunchWorkflow = { owner: string; node: string; from?: string; handoff?: string };

export type WorkerLaunch = {
	workspace: WorkerLaunchWorkspace;
	program?: string;
	account?: string;
	model?: string;
	thinkingLevel?: string;
	launchPreview?: AgentLaunchPreview;
	interactive?: boolean;
	link?: WorkerLaunchLink;
	refs?: WorkerLaunchRef[];
	workflow?: WorkerLaunchWorkflow;
};

/** An agent owed a Worker's reply: the sender, its newest message, the
 *  Worker's conversation revision when that message was heard, and the
 *  sender's own mailbox revision then (null when it could not be read). */
export type Owed = { from: string; mail: number; revision: number; askerMail: number | null };

/** A reply claimed for its sender and not yet known to be sent: the words
 *  as claimed and the send's idempotency key, so a re-run after a crash sends
 *  them once. */
export type Answering = { from: string; mail: number; key: string; body: string };

export type FellBack = { runsOn: string; because: string };

/** Work a resting Worker left outside a PR, read from its checkout at one rest
 *  revision: "woken" once it was asked to finish it, "flagged" once it rested
 *  again with it, for its supervisor and its lead to see. */
export type RestedWork = { revision: number; said: string; stage: "woken" | "flagged"; dismissed: boolean };

/** A ticket queued to a batch Worker: the delegate request that asked for it,
 *  its brief, and whether the Worker has been told it. */
export type BatchTicket = { ticket: string; requestId: string; brief: string; told: boolean };

/** Small tickets one Worker takes in turn on one branch, for one PR. */
export type WorkerBatch = { project: string; queue: BatchTicket[] };

export type RosterEntry = {
	slot: string;
	role: WorkerRole;
	origin: WorkerOrigin;
	supervisor: string | null;
	root: string;
	goal: string;
	/** The person's own words for the worker, said after the goal as their own turn. */
	instruction?: string;
	workspace?: WorkerWorkspace;
	launch?: WorkerLaunch;
	launchFailure?: { at: string; message: string };
	launchFailureMailedAt?: string;
	/** Where the Worker runs when the program it named was spent at delegation, and why. */
	fellBack?: FellBack;
	sessionId?: string;
	createdAt?: string;
	outcome?: { at: string; summary: string };
	result?: WorkerResult;
	recipe?: WorkerLaunch;
	retryOf?: string;
	requestId?: string;
	cancelRequestedAt?: string;
	cancelledAt?: string;
	named?: { revision: number; items: number; at: string; title?: string; policy?: number; ticket?: string; settled?: boolean };
	restNotifiedAt?: string;
	restNotifiedRevision?: number;
	completionReported?: boolean;
	completionMailedAt?: string;
	restNotifiedMessage?: string;
	/** How far talk-back has read this Worker: the input revision it last
	 *  saw on the board, and the mailbox revision it read up to then. */
	heard?: { input: number; mail: number };
	/** Every agent that mailed this Worker since its last reply, once each:
	 *  the sender, its newest message, and the Worker's conversation revision
	 *  when that message was heard. A sender leaves the list once its reply
	 *  is carried back. */
	owed?: readonly Owed[];
	/** Replies claimed for their senders, kept until their mail is sent. */
	answering?: readonly Answering[];
	leaving?: { at: string; reach: "worker" | "tree"; end: "archive" | "delete"; by?: Extract<WorkerOrigin, { kind: "user" | "session" }> };
	/** Why this Worker's archive did not land, and when. */
	leavingFailure?: { at: string; message: string };
	/** When the session that asked was told the archive did not land. */
	leavingFailureMailedAt?: string;
	departed?: boolean;
	/** When this Worker's session was first seen ended on the board, not archived. */
	endedAt?: string;
	/** The conversation epoch that ended at `endedAt`. */
	endedEpoch?: number;
	/** When an idle Worker's clone was removed to free disk, the Worker kept. */
	cloneReleasedAt?: string;
	archived?: boolean;
	archivedAt?: string;
	cloneRetention?: { at: string; reason: string; fragment?: string; freedBytes?: number };
	serviceData?: string[];
	done?: { at: string; summary: string; pr: number | null; inputRevision: number | null };
	/** When the Worker's lane last came to rest, and its last words then; gone while it works. */
	rested?: { at: string; said: string | null };
	restedWork?: RestedWork;
	/** The run of temporary provider failures Workers is retrying, kept across reloads. */
	providerRetry?: ProviderRetry;
	provisional?: boolean;
	/** The tickets this Worker works, by id. */
	tickets?: string[];
	batch?: WorkerBatch;
};

export type CleanupIntent = {
	slot: string;
	reason: "archive" | "delete";
	cwd: string;
	at: string;
	sessionId?: string;
};

export const isRetired = (entry: Pick<RosterEntry, "archived" | "departed">): boolean =>
	entry.archived === true || entry.departed === true;

export const launchOf = (entry: Pick<RosterEntry, "launch" | "recipe">): WorkerLaunch | undefined => entry.launch ?? entry.recipe;

export const entryOfSlot = (entries: readonly RosterEntry[], slot: string): RosterEntry | undefined => entries.find((entry) => entry.slot === slot);

export const entryOfSession = (entries: readonly RosterEntry[], session: string): RosterEntry | undefined => entries.find((entry) => entry.sessionId === session);

export const entryOfRequest = (entries: readonly RosterEntry[], requestId: string): RosterEntry | undefined => entries.find((entry) => entry.requestId === requestId);

export const workflowOf = (entry: Pick<RosterEntry, "launch" | "recipe">): WorkerLaunchWorkflow | undefined => launchOf(entry)?.workflow;

export type DraftConversationWear = {
	program: string;
	programLabel?: string;
	programIcon?: string;
	model?: string;
	thinkingLevel?: string;
};

export const draftLaunchPreview = (
	accepted: AgentLaunchPreview | undefined,
	current: DraftConversationWear | undefined,
): AgentLaunchPreview | undefined => {
	if (current === undefined) return accepted;
	const acceptedHere = accepted?.program.id === current.program ? accepted : undefined;
	const icon = current.programIcon ?? acceptedHere?.program.icon;
	const program = {
		id: current.program,
		label: current.programLabel ?? acceptedHere?.program.label ?? current.program,
		...(icon === undefined ? {} : { icon }),
	};
	let model: AgentLaunchPreview["model"] = acceptedHere?.model ?? { kind: "unknown" };
	if (current.model !== undefined) {
		const named = acceptedHere?.model.kind === "named" ? acceptedHere.model : undefined;
		if (named !== undefined && (current.model === named.value || current.model === named.name)) model = named;
		else if (acceptedHere?.model.kind === "selected" && current.model === acceptedHere.model.value) model = acceptedHere.model;
		else model = { kind: "named", value: current.model, name: current.model };
	}
	let effort: AgentLaunchPreview["effort"] = acceptedHere?.effort ?? { kind: "unknown" };
	if (current.thinkingLevel !== undefined) effort = { kind: "named", name: current.thinkingLevel };
	return { program, model, effort };
};
