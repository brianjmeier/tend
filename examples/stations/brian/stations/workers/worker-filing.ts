import { ticketKeyOf, type Project, type ProjectIndex, type TicketKey } from "./lib/inbox";
import type { WorkerSummary } from "./lib/worker-delegation";
import { looseSlot } from "./view-model-rows";

export type WorkerFiling = { readonly ticket: TicketKey; readonly project?: Project };

export type WorkersFiled = {
	/** By row slot: a Worker's slot, a loose session's `session:<id>`. */
	readonly filed: Readonly<Record<string, WorkerFiling>>;
	/** The index's projects some row names, in the index's order. */
	readonly projects: readonly Project[];
};

type Ticketed = Pick<WorkerSummary, "launchTicket" | "workspace" | "ticket" | "goal">;
type Filable = Ticketed & Pick<WorkerSummary, "slot">;

const branchOf = (workspace: WorkerSummary["workspace"]): string | null =>
	workspace !== undefined && "branch" in workspace ? workspace.branch : null;

/** What a station or Brian said beats what a model read: the launch's ticket
 *  ref, then the branch, then the namer's ticket, then the goal. */
export const workerTicketOf = (prefixes: readonly string[], worker: Ticketed): TicketKey | null =>
	worker.launchTicket?.toUpperCase() ??
	ticketKeyOf(prefixes, branchOf(worker.workspace)) ??
	worker.ticket?.toUpperCase() ??
	ticketKeyOf(prefixes, worker.goal);

/** Loose sessions have no roster entry: their name is all they say. */
export const workersFiled = (
	workers: readonly Filable[],
	loose: readonly { readonly id: string; readonly displayName?: string }[],
	index: ProjectIndex,
): WorkersFiled => {
	const tickets: [string, TicketKey | null][] = [
		...workers.map((worker): [string, TicketKey | null] => [worker.slot, workerTicketOf(index.prefixes, worker)]),
		...loose.map((session): [string, TicketKey | null] => [looseSlot(session.id), ticketKeyOf(index.prefixes, session.displayName)]),
	];
	const filed: Record<string, WorkerFiling> = {};
	const named = new Set<string>();
	for (const [slot, ticket] of tickets) {
		if (ticket === null) continue;
		const project = index.projectOf(ticket);
		filed[slot] = project === null ? { ticket } : { ticket, project };
		if (project !== null) named.add(project.id);
	}
	return { filed, projects: index.projects.filter((project) => named.has(project.id)) };
};
