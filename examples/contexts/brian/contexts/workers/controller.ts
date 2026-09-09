import { randomUUID } from "node:crypto";

import type { ConversationNamer } from "./lib/conversation-naming";
import {
	createWorkerDelegation,
	workerDelegation,
	type WorkerTend,
} from "./lib/worker-delegation";
import type { ManagedWorkspaces } from "./lib/managed-workspaces";
import {
	createCleanupQueue,
	createWorkerRoster,
	type CleanupQueue,
	type WorkerRoster,
} from "./lib/worker-roster";

export type {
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
 *  every personal context uses. */
export const workerController = workerDelegation;
