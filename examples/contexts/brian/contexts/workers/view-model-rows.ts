import type { WorkerState, WorkerSummary } from "./controller";
import type { MonitorFact, MonitorFacts } from "./lib/monitor-facts";
import { cueChip, type DeskReveal } from "./lib/desk-types";
import { slotFromDisplayName } from "./lib/worker-identity";
import type { ScreenSession, WorkerNode, WorkersScreen } from "./view-model";

/**
 * The Workers page's rows, decided (h5): one row grammar — dot · name ·
 * state word · hand line · chips · age — and the plates a grouping folds
 * them under (By state: Live / Resting; branch; machine; none). Pure over
 * the screen the view-model already builds, so every rule is a test.
 */

/** The kit's one state language (h1), spelled here so the view-model stays
 *  free of the kit at runtime (a type-only twin of `tend/kit`'s LifeState). */
export type RowLife =
	"working" | "settled" | "queued" | "needs" | "returned" | "resting" | "gone" | "broken";

export const ROW_WORD: Readonly<Record<RowLife, string>> = {
	working: "working",
	settled: "settled",
	queued: "queued",
	needs: "needs you",
	returned: "returned",
	resting: "resting",
	gone: "gone",
	broken: "failed",
};

export type WorkerRow = {
	slot: string;
	sessionId: string | null;
	name: string;
	life: RowLife;
	word: string;
	/** The agent's own line (its `setStatus` hand), when it wrote one. */
	hand: string | null;
	/** repo · branch, neutral mono. */
	chips: string[];
	/** `reveal · file · lines` when this Worker's agent has cued the human
	 *  (docs/pairing-on-workers.md) — a chip on the row, never a jump. */
	cue: string | null;
	/** This Worker's monitors, as the loop last saw them
	 *  (docs/worker-monitors.md) — one chip each after the cue. */
	monitors: MonitorFact[];
	/** When the row's fact happened: the report for a returned Worker, the
	 *  delegation otherwise; null when the roster never carried it. */
	at: string | null;
	machine: string | null;
	/** Background Workers under this one. */
	children: WorkerRow[];
};

export type GroupBy = "state" | "branch" | "machine" | "none";

export const GROUP_LABEL: Readonly<Record<GroupBy, string>> = {
	state: "By state",
	branch: "By branch",
	machine: "By machine",
	none: "No grouping",
};

export type WorkerPlate = {
	/** Null for the one unlabelled list `none` draws. */
	label: string | null;
	rows: WorkerRow[];
};

/** '14m' · '2h' · '3d' — the age a row prints beside its word. */
export const ageOf = (iso: string | null, now: number): string => {
	if (iso === null) return "";
	const then = Date.parse(iso);
	if (Number.isNaN(then)) return "";
	const minutes = Math.max(0, Math.round((now - then) / 60_000));
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 48) return `${hours}h`;
	return `${Math.round(hours / 24)}d`;
};

/** The state a session's glance says, when a Worker is running. */
const sessionLife = (session: ScreenSession | undefined): RowLife => {
	if (session === undefined) return "working";
	if (session.alive === false) return "resting";
	const conversation = session.conversation;
	if (conversation === undefined) return "settled";
	if ((conversation.pendingRequests ?? 0) > 0 || conversation.status === "waiting") return "needs";
	if (conversation.status === "running" || conversation.status === "compacting") return "working";
	if (conversation.status === "exited") return "resting";
	return "settled";
};

export const lifeOf = (state: WorkerState, session: ScreenSession | undefined): RowLife => {
	switch (state) {
		case "running":
			return sessionLife(session);
		case "returned":
			return "returned";
		case "pending":
			return "queued";
		case "failed":
			return "broken";
		case "departed":
			return "gone";
		default:
			/* The roster's 'resting' is a lane at rest (idle after work, or
			   exited): the session's glance says which — settled while it
			   lives, resting once it has gone quiet (h1). */
			return session === undefined ? "resting" : sessionLife(session);
	}
};

const chipsOf = (workspace: WorkerSummary["workspace"] | undefined): string[] =>
	workspace === undefined || workspace.mode !== "isolated"
		? []
		: [workspace.repository, workspace.branch];

const handOf = (session: ScreenSession | undefined): string | null => {
	const line = session?.conversation?.statusLine;
	return line === undefined || line.trim() === "" ? null : line;
};

/** The cue chip a session's row wears, when its agent has cued. */
const cueOf = (sessionId: string | null, reveal: Readonly<Record<string, DeskReveal>>): string | null => {
	const cue = sessionId === null ? undefined : reveal[sessionId];
	return cue === undefined ? null : cueChip(cue);
};

const monitorsOf = (sessionId: string | null, monitors: MonitorFacts): MonitorFact[] =>
	sessionId === null ? [] : (monitors[sessionId] ?? []);

const rowOf = (
	node: WorkerNode,
	bySlot: ReadonlyMap<string, WorkerSummary>,
	sessions: ReadonlyMap<string, ScreenSession>,
	reveal: Readonly<Record<string, DeskReveal>>,
	monitors: MonitorFacts,
): WorkerRow => {
	const worker = bySlot.get(node.slot);
	const session = node.sessionId === null ? undefined : sessions.get(node.sessionId);
	const life = worker === undefined ? sessionLife(session) : lifeOf(worker.state, session);
	return {
		slot: node.slot,
		sessionId: node.sessionId,
		name: node.name,
		life,
		word:
			worker?.state === "returned" && worker.result?.status === "failed"
				? "failed"
				: worker?.state === "returned" && worker.result?.status === "cancelled"
					? "cancelled"
					: worker?.state === "failed" && worker.failure !== undefined
						? "launch failed"
						: ROW_WORD[life],
		hand: handOf(session),
		chips: chipsOf(worker?.workspace),
		cue: cueOf(node.sessionId, reveal),
		monitors: monitorsOf(node.sessionId, monitors),
		at: worker?.result?.at ?? worker?.outcome?.at ?? worker?.createdAt ?? null,
		machine: session?.machine ?? null,
		children: node.children.map((child) => rowOf(child, bySlot, sessions, reveal, monitors)),
	};
};

/** A session the roster does not place (an arrival, a moved conversation):
 *  a plain row, its name the goal once named. */
const looseRowOf = (session: ScreenSession, reveal: Readonly<Record<string, DeskReveal>>): WorkerRow => {
	const displayName = session.displayName ?? session.id;
	const life = sessionLife(session);
	return {
		slot: `session:${session.id}`,
		sessionId: session.id,
		name:
			slotFromDisplayName(displayName) === undefined
				? displayName
				: displayName.slice(displayName.indexOf(" · ") + 3),
		life,
		word: ROW_WORD[life],
		hand: handOf(session),
		chips: [],
		cue: cueOf(session.id, reveal),
		monitors: [],
		/* A loose session ages by its own clock (ledger 18 a). */
		at: session.createdAt ?? null,
		machine: session.machine ?? null,
		children: [],
	};
};

/** Every top-level row of the page, in the screen's order (newest first),
 *  loose sessions after the roster's. `reveal` is the draw's per-session
 *  cue map and `monitors` its per-session monitor facts; absent, no row
 *  wears a cue or a monitor. */
export const topRowsOf = (
	screen: WorkersScreen,
	workers: readonly WorkerSummary[],
	sessions: readonly ScreenSession[],
	reveal: Readonly<Record<string, DeskReveal>> = {},
	monitors: MonitorFacts = {},
): WorkerRow[] => {
	const bySlot = new Map(workers.map((worker) => [worker.slot, worker]));
	const byId = new Map(sessions.map((session) => [session.id, session]));
	const rostered = screen.tops.flatMap((top) =>
		(top.kind === "worker" ? [top.node] : top.nodes).map((node) => rowOf(node, bySlot, byId, reveal, monitors)),
	);
	const loose = screen.loose.flatMap((id) => {
		const session = byId.get(id);
		return session === undefined ? [] : [looseRowOf(session, reveal)];
	});
	return [...rostered, ...loose];
};

const isResting = (row: WorkerRow): boolean => row.life === "resting" || row.life === "gone";

/** The plates a grouping folds the rows under. State = Live / Resting (the
 *  drawing); branch and machine = one plate per value, unknown last; none =
 *  one unlabelled list. Empty plates are not drawn. */
export const platesOf = (rows: readonly WorkerRow[], groupBy: GroupBy): WorkerPlate[] => {
	if (groupBy === "none") return [{ label: null, rows: [...rows] }];
	if (groupBy === "state") {
		const live = rows.filter((row) => !isResting(row));
		const resting = rows.filter(isResting);
		return [
			...(live.length === 0 ? [] : [{ label: "Live", rows: live }]),
			...(resting.length === 0 ? [] : [{ label: "Resting", rows: resting }]),
		];
	}
	const keyOf = (row: WorkerRow): string | null =>
		groupBy === "branch" ? (row.chips[1] ?? null) : row.machine;
	const plates = new Map<string, WorkerRow[]>();
	const unknown: WorkerRow[] = [];
	for (const row of rows) {
		const key = keyOf(row);
		if (key === null) unknown.push(row);
		else plates.set(key, [...(plates.get(key) ?? []), row]);
	}
	return [
		...[...plates].map(([label, plateRows]) => ({ label, rows: plateRows })),
		...(unknown.length === 0
			? []
			: [{ label: groupBy === "branch" ? "No branch" : "No machine", rows: unknown }]),
	];
};
