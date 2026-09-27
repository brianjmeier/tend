import { basename } from "node:path";

import type { Ask } from "./lib/asks";
import type { DeskBackend, DeskRoot } from "./lib/desk-backend";
import type { DeskFiles, DeskReveal } from "./lib/desk-types";
import type { MonitorFacts } from "./monitors/monitor-facts";
import type { WorkerSummary, WorkersProjection } from "./lib/worker-delegation";
import type { FolderRecord } from "./folders/worker-folders";
import type { RosterEntry } from "./lib/worker-roster";
import type { WorkflowRecord } from "./workflows/workflow-record";

export type {
	CloneInventoryRow,
	WorkerCard,
	WorkerGroup,
	WorkerState,
	WorkerSummary,
	WorkersProjection,
	WorkspaceChoice,
} from "./lib/worker-delegation";
export type { WorkerRole } from "./lib/worker-roster";

/* ————— pairing on Workers (docs/pairing-on-workers.md) ————— */

/**
 * The draw the Workers region and desk read: the roster's projection plus
 * three plain facts per session — where its Files stand (`files`), what
 * its agent is pointing at (`reveal`) and what its monitors last said
 * (`monitors`, docs/worker-monitors.md). Absent on a projection built by
 * hand, so every reader treats them as optional.
 */
export type WorkersDraw = WorkersProjection & {
	/** The configured GitHub login, so a branch chip drops its owner prefix (R3). */
	login?: string;
	files?: Readonly<Record<string, DeskFiles>>;
	reveal?: Readonly<Record<string, DeskReveal>>;
	monitors?: MonitorFacts;
	/** When each Worker last said it moved its own tree (DK-12). */
	treeMoved?: Readonly<Record<string, string>>;
	/** Every Worker's workflow (workflows/workflow-record): its nodes, who stands in and passed through each, its edges — facts the view draws under the Worker. */
	workflows?: readonly WorkflowRecord[];
};

/** The draw: the roster's projection with its pairing facts (files,
 *  reveal), its monitors, and the folders its Workers are filed in.
 *  Folders are this context's own record — Tend core never reads a field
 *  of them (concepts.md). */
export type WorkerRegion = WorkersDraw & {
	folders?: FolderRecord;
	/** The open asks of the shared record (lib/asks): a row whose session asked reads its word and its answer off them. */
	asks?: readonly Ask[];
	/** The catalog's names, for the intake's repository choice. */
	repositories?: readonly string[];
	/** The catalog's default repository, if it has one. */
	defaultRepository?: string;
	/** Where this station's workers run, in the setting's own word. */
	machine?: string;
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
	if (workspace === undefined || workspace.mode === "foreign" || workspace.mode === "conversation") return null;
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
	const isStillHere = (worker: WorkerSummary): worker is WorkerSummary & { sessionId: string } =>
		worker.sessionId !== null && onBoard.has(worker.sessionId) && worker.state !== "archived" && worker.state !== "departed";
	const files = Object.fromEntries(
		projection.workers.filter(isStillHere).flatMap((worker) => {
			const root = workerRoot(worker);
			return root === null ? [] : [[worker.sessionId, backend.filesEntry(root)] as const];
		}),
	);
	return { ...projection, files, reveal: backend.reveals(sessions), treeMoved: backend.treesMoved(sessions) };
};
