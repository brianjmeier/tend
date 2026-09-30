import type { ManagedRepository } from "./managed-workspaces";
import type { WorkerResult } from "./worker-diagnostics";

/**
 * What one line of the Workers roster says — and the cleanup intent written
 * before a clone is reclaimed. Pure shapes and the questions an entry answers
 * for itself; the file, its decoder and its store are worker-roster.ts.
 */

export type WorkerRole = "frontline" | "background";

export type WorkerOrigin =
	| { kind: "user" }
	| { kind: "session"; sessionId: string }
	| { kind: "station"; stationId: string; goal: string };

export type WorkerWorkspace =
	| { mode: "conversation" }
	| { mode: "shared"; cwd: string }
	| { mode: "isolated"; cwd: string; repository: string; branch: string }
	/** A session adopted from elsewhere (dragged in): it works in a checkout
	 *  of its own that Tend never provisioned, never reclaims, never restores. */
	| { mode: "foreign" };

/** The durable recipe written before provisioning starts. Resolved checkout
 * paths belong in `workspace`; this shape contains only caller intent, so an
 * accepted delegation can survive a reload while cloning is still underway. */
export type WorkerLaunchWorkspace =
	| { mode: "conversation" }
	| {
			mode: "shared" | "isolated";
			repository?: ManagedRepository;
			branch?: string;
	  }
	| { mode: "attached"; cwd: string };

/** A shape to link at spawn (the daemon's SpawnLink): delegate from a shape. */
export type WorkerLaunchLink = { session?: string; board: string; shape: string };

/** What the Worker is on — a ticket, a PR — as its session wears it from spawn (the daemon's SessionRef): the chip prints the id, `url` is where it lives outside Tend, `target` the desk inside Tend that stands for it. */
export type WorkerLaunchRef = { kind: string; id: string; url?: string; target?: { station: string; desk: string } };

/** Where a launch goes once its session lands, when a workflow delegated it:
 *  the orchestrator whose workflow it is, the node, the node it was delegated
 *  from, and the stored handoff it carries. The delegation carries it
 *  durably with the launch and never reads it; Workers' workflows do. */
export type WorkerLaunchWorkflow = { owner: string; node: string; from?: string; handoff?: string };

export type WorkerLaunch = {
	workspace: WorkerLaunchWorkspace;
	/** Chosen at acceptance so a resumed launch keeps the same program. */
	program?: string;
	model?: string;
	thinkingLevel?: string;
	interactive?: boolean;
	link?: WorkerLaunchLink;
	refs?: WorkerLaunchRef[];
	workflow?: WorkerLaunchWorkflow;
};

export type RosterEntry = {
	slot: string;
	role: WorkerRole;
	origin: WorkerOrigin;
	supervisor: string | null;
	root: string;
	goal: string;
	/** Absent only while an accepted launch has not finished provisioning. */
	workspace?: WorkerWorkspace;
	/** Present from durable acceptance until a session is adopted. */
	launch?: WorkerLaunch;
	/** A terminal startup failure. The launch recipe remains for audit and
	 * explicit archive, but reconciliation will not retry it. */
	launchFailure?: { at: string; message: string };
	/** The terminal failure envelope reached the supervisor's mailbox. */
	launchFailureMailedAt?: string;
	sessionId?: string;
	/**
	 * When the delegation intent was written. Optional so a roster file from
	 * before this field stays valid; it is the only recency fact the roster
	 * has (slots are random, not time-ordered) and it exists to order the
	 * region, never to be displayed as a date.
	 */
	createdAt?: string;
	outcome?: { at: string; summary: string };
	result?: WorkerResult;
	recipe?: WorkerLaunch;
	retryOf?: string;
	/** The durable request another station asked for this Worker by; one request is one Worker. */
	requestId?: string;
	cancelRequestedAt?: string;
	/** The last naming pass: the conversation revision and item count it saw,
	 *  and the title it settled on (absent when the model gave none or the
	 *  call failed — the stamp still stands, so a broken namer is asked again
	 *  only when the conversation has moved on). `policy` is absent on legacy
	 *  names and lets a newer naming policy correct them once. */
	named?: { revision: number; items: number; at: string; title?: string; policy?: number };
	/** The current rest transition was claimed for supervisor notification. */
	restNotifiedAt?: string;
	/** Highest supervisor-mailbox revision durably claimed for a rest
	 *  notification. Kept across revives so an old report cannot cross cycles. */
	restNotifiedRevision?: number;
	/** The stamp of the last queue message this background lane sent its own
	 *  supervisor in the current rest cycle; cleared with the cycle. The
	 *  station authors a handle's send as the station, so this stamp — not the
	 *  mailbox — is what tells the rest scan its report went out. */
	reportedToSupervisorAt?: string;
	/** Whether the claimed mailbox slice contained a report from this Worker.
	 *  Kept with the claim so a crash recovery sends the identical body. */
	completionReported?: boolean;
	/** The claimed completion mail was delivered to the supervisor. */
	completionMailedAt?: string;
	departed?: boolean;
	/** The record left the canvas; cloneRetention records any preserved files. The recipe stays so
	 *  `restore` can reprovision the same managed path before a revive. */
	archived?: boolean;
	/** Archived with work only its clone holds: the clone stays with the
	 *  archived record until the record is restored or deleted. The
	 *  controller's sentence, and since R7 the fragment a row prints. */
	cloneRetention?: { at: string; reason: string; fragment?: string };
	/** The Docker projects whose containers the archive stopped and whose
	 *  volumes and network it kept with the kept clone; a delete drops them. */
	serviceData?: string[];
	/** The Worker's own word that its work is finished — on GitHub as `pr`
	 *  when there is one — and that what becomes of it is the person's call. */
	done?: { at: string; summary: string; pr: number | null };
	/** A New worker draft: started before its first word, its session kept
	 *  unlisted, off the roster's rows, until the person's first message
	 *  locks it — or discarded, session and clone, when the draft closes. */
	provisional?: boolean;
};

/**
 * One durable cleanup intent, written before any side effect of removal.
 *
 * It holds the roster slot and the managed workspace path the hook is about
 * to reclaim, so a daemon that dies mid-cleanup resumes from the queue on the
 * next activation instead of leaking or double-deleting a clone.
 */
export type CleanupIntent = {
	slot: string;
	reason: "archive";
	cwd: string;
	at: string;
	/** Absent when the Worker never became a session: a delegation whose
	 *  spawn was lost still prepared a clone, and the slot is its identity. */
	sessionId?: string;
};

/** Off the board for good: archived, or departed to another station. */
export const isRetired = (entry: Pick<RosterEntry, "archived" | "departed">): boolean =>
	entry.archived === true || entry.departed === true;
