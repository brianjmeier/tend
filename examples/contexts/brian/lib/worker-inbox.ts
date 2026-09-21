import type { WorkerSummary } from "./worker-delegation";
import { goalTitle } from "./text";
import { slotFromDisplayName } from "./worker-identity";

/**
 * The rows this context publishes to the daemon's inbox feed (h6): a
 * background Worker that RETURNED with a report, and a delegation whose
 * launch FAILED. The daemon lifts `draw.inbox` into the feed, keeps the
 * read marks, and ages each row by `at` — the item's own time, never the
 * session's. Pure: the projection in, rows out, so the shape is a test.
 */

export type WorkerInboxRow = {
	id: string;
	kind: "returned" | "failed" | "needs";
	title: string;
	what: string;
	/** ISO — when the report or the failure landed. */
	at: string;
	/** A `needs` row asks for the person: it stands unresolved until they act. */
	unresolved?: true;
	/** The row's Reply: a user-only action of this context and what to send it (an ask's `answer`). */
	reply?: { action: string; input?: unknown };
	target?: { kind: "session"; id: string };
};

type Sessions = ReadonlyMap<string, { displayName: string }>;

const WHAT_CLIP = 120;

const clipWhat = (text: string): string => {
	const line = goalTitle(text).trim();
	return line.length <= WHAT_CLIP ? line : `${line.slice(0, WHAT_CLIP - 1)}…`;
};

/** The spoken name: the session's title once the namer spoke, the goal while
 *  the name still wears the `worker:<slot>` join key or no session exists. */
export const workerTitle = (
	worker: Pick<WorkerSummary, "goal" | "sessionId">,
	sessions: Sessions,
): string => {
	const session = worker.sessionId === null ? undefined : sessions.get(worker.sessionId);
	if (session === undefined) return worker.goal;
	return slotFromDisplayName(session.displayName) === undefined ? session.displayName : worker.goal;
};

/** Where the row opens: the Worker's session, when it has one. */
const targetOf = (worker: Pick<WorkerSummary, "sessionId">): Pick<WorkerInboxRow, "target"> =>
	worker.sessionId === null ? {} : { target: { kind: "session", id: worker.sessionId } };

const isOnTheBoard = (worker: WorkerSummary): boolean => worker.state !== "archived" && worker.state !== "departed";

/* The Worker said it is done: what becomes of it is the person's call, so the
   row asks for him and stays until he makes it. */
const doneRowOf = (worker: WorkerSummary, sessions: Sessions): WorkerInboxRow | undefined => {
	if (worker.done === undefined || !isOnTheBoard(worker)) return undefined;
	const pr = worker.done.pr === null ? "" : ` · PR #${worker.done.pr}`;
	return { id: `done:${worker.slot}`, kind: "needs", title: workerTitle(worker, sessions), what: `done: ${clipWhat(worker.done.summary)}${pr}`, at: worker.done.at, unresolved: true, ...targetOf(worker) };
};

const returnedRowOf = (worker: WorkerSummary, sessions: Sessions): WorkerInboxRow | undefined => {
	if (worker.state !== "returned") return undefined;
	if (worker.result?.status === "failed") {
		return { id: `failed:${worker.slot}`, kind: "failed", title: workerTitle(worker, sessions), what: `failed: ${clipWhat(worker.result.summary)}`, at: worker.result.at, ...targetOf(worker) };
	}
	if (worker.outcome === undefined) return undefined;
	return { id: `returned:${worker.slot}`, kind: "returned", title: workerTitle(worker, sessions), what: `returned: ${clipWhat(worker.outcome.summary)}`, at: worker.outcome.at, ...targetOf(worker) };
};

const launchFailedRowOf = (worker: WorkerSummary, sessions: Sessions): WorkerInboxRow | undefined =>
	worker.state === "failed" && worker.failure !== undefined
		? { id: `failed:${worker.slot}`, kind: "failed", title: workerTitle(worker, sessions), what: `launch failed: ${clipWhat(worker.failure.message)}`, at: worker.failure.at }
		: undefined;

/** The Worker's one row, by the first of its words that stands: done, returned, launch failed. */
const rowOf = (worker: WorkerSummary, sessions: Sessions): WorkerInboxRow | undefined =>
	doneRowOf(worker, sessions) ?? returnedRowOf(worker, sessions) ?? launchFailedRowOf(worker, sessions);

export const workerInboxRows = (workers: readonly WorkerSummary[], sessions: Sessions): WorkerInboxRow[] =>
	workers.flatMap((worker) => rowOf(worker, sessions) ?? []);
