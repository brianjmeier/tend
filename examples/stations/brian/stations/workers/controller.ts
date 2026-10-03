import { basename } from "node:path";

import type { Ask } from "./lib/asks";
import type { DeskBackend, DeskRoot } from "./lib/desk-backend";
import type { DeskFiles, DeskReveal } from "./lib/desk-types";
import type { MonitorFacts } from "./monitors/monitor-facts";
import type { WorkerSummary, WorkersProjection } from "./lib/worker-delegation";
import type { FolderRecord } from "./folders/worker-folders";
import type { RosterEntry } from "./lib/worker-roster";
import type { DaySuggestion } from "./tidy-proposals";

export type {
	WorkerCard,
	WorkerGroup,
	WorkerState,
	WorkerSummary,
	WorkersProjection,
	WorkspaceChoice,
} from "./lib/worker-delegation";
export type { WorkerRole } from "./lib/worker-roster";


export type WorkersDraw = WorkersProjection & {
	login?: string;
	files?: Readonly<Record<string, DeskFiles>>;
	reveal?: Readonly<Record<string, DeskReveal>>;
	monitors?: MonitorFacts;
	treeMoved?: Readonly<Record<string, string>>;
};

export type WorkerRegion = WorkersDraw & {
	folders?: FolderRecord;
	tidy?: readonly DaySuggestion[];
	asks?: readonly Ask[];
	repositories?: readonly string[];
	defaultRepository?: string;
	machine?: string;
};

const rootNameOf = (slot: string): string => `worker:${slot}`;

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

export const isForeign = (worker: Pick<WorkerSummary | RosterEntry, "workspace">): boolean =>
	worker.workspace !== undefined && worker.workspace.mode === "foreign";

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
