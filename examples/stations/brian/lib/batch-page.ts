import { createLeadPage, escaped, type LeadPageIo, type LeadPageTend } from "./lead-page";
import type { RosterEntry } from "./roster-entry";
import { isStandingBatch } from "./worker-batches";
import type { WorkerSession } from "./worker-tend";

export const BATCHES_BOARD = "batches";
export const BATCHES_PAGE = "batches";
const BATCHES_BOARD_NAME = "Batches of small tickets";

type BoardSession = Pick<WorkerSession, "id" | "displayName">;

const queueOf = (entry: RosterEntry): string =>
	(entry.batch?.queue ?? []).map((queued) => `${escaped(queued.ticket)} (${queued.told ? "given" : "queued"})`).join(", ");

const lineOf = (entry: RosterEntry, session: BoardSession | undefined): string => {
	const project = escaped(entry.batch?.project ?? "");
	return session === undefined
		? `<li>Starting · ${project} · ${queueOf(entry)}</li>`
		: `<li><a data-board-session="${escaped(session.id)}" class="tend-chip">Open</a> ${escaped(session.displayName)} · ${project} · ${queueOf(entry)}</li>`;
};

/** The lead's page: one line per open batch Worker, with its queue of tickets in order. */
export const createBatchesPage = (station: string, io: LeadPageIo) => {
	const keep = createLeadPage({ station, board: BATCHES_BOARD, page: BATCHES_PAGE, name: BATCHES_BOARD_NAME }, io);
	return (tend: LeadPageTend, lead: string | null, entries: readonly RosterEntry[], sessions: readonly BoardSession[]): Promise<void> => {
		const bySession = new Map(sessions.map((session) => [session.id, session]));
		const lines = entries.filter(isStandingBatch).map((entry) => lineOf(entry, entry.sessionId === undefined ? undefined : bySession.get(entry.sessionId)));
		return keep(tend, lead, lines.length === 0 ? "" : `<h1>${BATCHES_BOARD_NAME}</h1><ul>${lines.join("")}</ul>`);
	};
};
