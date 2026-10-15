import type { SessionPeerRef } from "tend";

import { projectFiled, projectsNamed, ticketKeyOf, type Project, type ProjectIndex, type TicketKey } from "./lib/projects";
import type { WorkerSummary } from "./lib/worker-delegation";
import { looseSlot } from "./view-model-rows";

export type WorkerFiling = { readonly ticket: TicketKey | null; readonly project: Project | null };

export type WorkersFiled = {
	/** By row slot: a Worker's slot, a loose session's `session:<id>`. */
	readonly filed: Readonly<Record<string, WorkerFiling>>;
	/** The index's projects some row names, in the index's order. */
	readonly projects: readonly Project[];
};

type Ticketed = Pick<WorkerSummary, "launchTicket" | "workspace" | "ticket" | "goal">;
type Filable = Ticketed & Pick<WorkerSummary, "slot" | "sessionId">;
type FiledSession = { readonly id: string; readonly displayName?: string; readonly refs?: readonly SessionPeerRef[] };

const branchOf = (workspace: WorkerSummary["workspace"]): string | null =>
	workspace !== undefined && "branch" in workspace ? workspace.branch : null;

/** The ticket a Worker's session wears. What a station or Brian said beats
 *  what a model read: the launch's ticket ref, then the branch, then the
 *  namer's ticket. */
export const workerWornTicketOf = (prefixes: readonly string[], worker: Omit<Ticketed, "goal">): TicketKey | null =>
	worker.launchTicket?.toUpperCase() ??
	ticketKeyOf(prefixes, branchOf(worker.workspace)) ??
	worker.ticket?.toUpperCase() ??
	null;

/** The ticket a Worker files under: the one it wears, then its goal. */
export const workerTicketOf = (prefixes: readonly string[], worker: Ticketed): TicketKey | null =>
	workerWornTicketOf(prefixes, worker) ?? ticketKeyOf(prefixes, worker.goal);

/** Every session on the station files by the project ref it wears, else by
 *  its ticket: a Worker's from its roster entry, a loose session's from its
 *  name, which is all it says. */
export const workersFiled = (workers: readonly Filable[], sessions: readonly FiledSession[], index: ProjectIndex): WorkersFiled => {
	const byId = new Map(sessions.map((session) => [session.id, session]));
	const refsOf = (sessionId: string | null) => (sessionId === null ? [] : byId.get(sessionId)?.refs ?? []);
	const rostered = new Set(workers.map((worker) => worker.sessionId));
	const facts = [
		...workers.map((worker) => ({ slot: worker.slot, refs: refsOf(worker.sessionId), ticket: workerTicketOf(index.prefixes, worker) })),
		...sessions.filter((session) => !rostered.has(session.id)).map((session) => ({ slot: looseSlot(session.id), refs: session.refs ?? [], ticket: ticketKeyOf(index.prefixes, session.displayName) })),
	];
	const filed = facts
		.map(({ slot, refs, ticket }) => ({ slot, filing: { ticket, project: projectFiled(index, { refs, ticket }) } }))
		.filter(({ filing }) => filing.ticket !== null || filing.project !== null);
	return {
		filed: Object.fromEntries(filed.map(({ slot, filing }) => [slot, filing])),
		projects: projectsNamed(index.projects, filed.map(({ filing }) => filing)),
	};
};
