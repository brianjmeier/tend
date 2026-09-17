import { randomUUID } from "node:crypto";
import { basename } from "node:path";

import type { ConversationNamer } from "./lib/conversation-naming";
import {
	createWorkerDelegation,
	workerDelegation,
	type WorkerSummary,
	type WorkersProjection,
	type WorkerTend,
} from "./lib/worker-delegation";
import type { ManagedWorkspaces } from "./lib/managed-workspaces";
import type { MonitorFacts } from "./lib/monitor-facts";
import type { DeskBackend, DeskRoot } from "./lib/desk-backend";
import type { DeskFiles, DeskReveal } from "./lib/desk-types";
import type { WorkflowRecord } from "./lib/workflow-record";
import {
	createCleanupQueue,
	createWorkerRoster,
	type CleanupQueue,
	type RosterEntry,
	type WorkerRoster,
} from "./lib/worker-roster";

export type {
	CloneInventoryRow,
	DelegateWorkerInput,
	WorkerCard,
	WorkerContext,
	WorkerGroup,
	WorkerState,
	WorkerSummary,
	WorkersProjection,
	WorkerTend,
	WorkspaceChoice,
} from "./lib/worker-delegation";
export type { RosterEntry, WorkerOrigin, WorkerRole, WorkerWorkspace } from "./lib/worker-roster";

/** The whole Workers controller over injected seams — the shape tests drive.
 *  (The frozen one-time conversation import retired with the chat surface:
 *  pi refuses `--fork` with `--session`, and every lane carries one now —
 *  conversations-everywhere D1.) */
export const createWorkerController = ({
	roster = createWorkerRoster(),
	cleanup = createCleanupQueue(),
	workspacesFor,
	createSlot = randomUUID,
	now = () => new Date().toISOString(),
	namerFor,
}: {
	workspacesFor(tend: WorkerTend, namespace: string): ManagedWorkspaces;
	roster?: WorkerRoster;
	cleanup?: CleanupQueue;
	createSlot?: () => string;
	now?: () => string;
	namerFor?(tend: WorkerTend): ConversationNamer;
}) =>
	createWorkerDelegation({
		roster,
		cleanup,
		workspacesFor,
		createSlot,
		now,
		...(namerFor === undefined ? {} : { namerFor }),
	});

/** The Workers context's own controller: the shared userland delegation
 *  every authored context uses. */
export const workerController = workerDelegation;

/* ————— pairing on Workers (docs/pairing-on-workers.md) ————— */

/**
 * The draw the Workers region and desk read: the roster's projection plus
 * three plain facts per session — where its Files stand (`files`), what
 * its agent is pointing at (`reveal`) and what its monitors last said
 * (`monitors`, docs/worker-monitors.md). Absent on a projection built by
 * hand, so every reader treats them as optional.
 */
export type WorkersDraw = WorkersProjection & {
	/** Brian's own GitHub login, so a branch chip drops its owner prefix (R3). */
	login?: string;
	files?: Readonly<Record<string, DeskFiles>>;
	reveal?: Readonly<Record<string, DeskReveal>>;
	monitors?: MonitorFacts;
	/** When each Worker last said it moved its own tree (DK-12). */
	treeMoved?: Readonly<Record<string, string>>;
	/** Every Worker's workflow (lib/workflow-record): its nodes, who stands in and passed through each, its edges — facts the view draws under the Worker. */
	workflows?: readonly WorkflowRecord[];
};

/** The root name a Worker's files are addressed by: its durable slot. */
const rootNameOf = (slot: string): string => `worker:${slot}`;

/**
 * The root a Worker's desk stands on, read off the roster: an isolated
 * Worker's managed clone, or the shared checkout it joined. `null` for a
 * Worker still provisioning (no workspace yet) and for a foreign one — a
 * session dragged in from elsewhere works in a checkout Tend never
 * provisioned, and the desk has no Files for it. No new configuration: the
 * roster already records the path per slot.
 */
export const workerRoot = (
	worker: Pick<WorkerSummary | RosterEntry, "slot" | "workspace">,
): DeskRoot | null => {
	const workspace = worker.workspace;
	if (workspace === undefined || workspace.mode === "foreign") return null;
	return {
		name: rootNameOf(worker.slot),
		label: workspace.mode === "isolated" ? `${workspace.repository} · ${workspace.branch}` : `${basename(workspace.cwd)} · shared`,
		absolutePath: workspace.cwd,
	};
};

/** A foreign Worker — the one refusal with words of its own, kept apart
 *  from "no workspace yet". */
export const isForeign = (worker: Pick<WorkerSummary | RosterEntry, "workspace">): boolean =>
	worker.workspace !== undefined && worker.workspace.mode === "foreign";

/**
 * The projection with its pairing facts: one `files` entry per Worker on
 * the board with a root, and the cues the backend holds for sessions still
 * here. Archived and departed Workers have left the board and get no entry.
 */
export const withDeskFacts = (
	projection: WorkersProjection,
	sessions: readonly { id: string }[],
	backend: Pick<DeskBackend, "filesEntry" | "reveals" | "treesMoved">,
): WorkersDraw => {
	const onBoard = new Set(sessions.map((session) => session.id));
	const files: Record<string, DeskFiles> = {};
	for (const worker of projection.workers) {
		if (worker.sessionId === null || !onBoard.has(worker.sessionId)) continue;
		if (worker.state === "archived" || worker.state === "departed") continue;
		const root = workerRoot(worker);
		if (root !== null) files[worker.sessionId] = backend.filesEntry(root);
	}
	return { ...projection, files, reveal: backend.reveals(sessions), treeMoved: backend.treesMoved(sessions) };
};
