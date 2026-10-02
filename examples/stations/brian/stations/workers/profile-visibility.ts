import { sessionKey, type StationNavigationRow, type StationPresenter, type StationSearchRow } from "tend/kit";
import type { WorkerRegion } from "./controller";
import { clip, countWord } from "./lib/text";
import { NEW_WORKER_DESK } from "./new-worker";
import { presentWorkers } from "./presentation";
import { workersScreen } from "./view-model";
import { ageOf, dotOf, topRowsOf, type WorkerRow } from "./view-model-rows";

/** How much of a row's hand line ⌘K's sub carries (CK-03). */
const SEARCH_LINE_LIMIT = 72;

/** A Worker's ⌘K row (CK-03): the same desk its sidebar row opens, with
 *  what the page's row says — the very word the row prints (`settled` ·
 *  `returned` · `needs you · 1 of 3`, one source, review 2 q5: ⌘K said
 *  "done" where the row said "settled"), its dot, its hand line clipped,
 *  its age — so the palette's sub reads `line · working · 14m`, never the
 *  bare station name. The chips are keywords: a branch finds its Worker. */
export const workerSearchRow = (row: WorkerRow & { sessionId: string }, now: number): StationSearchRow => {
	const age = ageOf(row.at, now);
	return {
		id: row.sessionId,
		sessionId: row.sessionId,
		title: row.name,
		state: dotOf(row),
		word: row.word,
		...(row.hand === null ? {} : { subtitle: clip(row.hand, SEARCH_LINE_LIMIT) }),
		...(age.length === 0 ? {} : { age }),
		keywords: [...row.chips.map((chip) => chip.text), ...(row.branch === null ? [] : [row.branch]), ...(row.machine === null ? [] : [row.machine])],
		target: { desk: sessionKey(row.sessionId) },
	};
};

const flatten = (rows: readonly WorkerRow[]): WorkerRow[] => rows.flatMap((row) => [row, ...flatten(row.children)]);

/** Publish the same filtered reading to the sidebar and command palette.
 *
 * Each row targets the Worker's desk, keyed by its session id (the
 * `Desk` export in tend.view.tsx): the sidebar and ⌘K land on the Worker's
 * Files, Board and Chat. Explicit sessionId preserves sidebar lineage when
 * the destination is a desk; never rely on the shell interpreting desk keys.
 * The shell reads this row for the desk tab's
 * title and state — a desk tab left to itself prints its key, the session
 * id. The board's own row press opens that same desk (DK-05: one destination). */
export function presentProfileWorkers(
	props: Parameters<StationPresenter<WorkerRegion | null>>[0],
): ReturnType<StationPresenter> {
	const { draw, sessions } = props;
	const now = Date.now();
	const tops = topRowsOf(workersScreen(draw, sessions), draw?.workers ?? [], sessions, {}, {}, now, draw?.login ?? null, []);
	const rows = flatten(tops);
	const seen = new Set<string>();
	const placed = rows.flatMap((row): (WorkerRow & { sessionId: string })[] => {
		if (row.sessionId === null || seen.has(row.sessionId)) return [];
		seen.add(row.sessionId);
		return [{ ...row, sessionId: row.sessionId }];
	});
	return {
		...presentWorkers({ draw, sessions, now: props.now }),
		subtitle: `Work${draw?.machine === undefined ? "" : ` · ${draw.machine === "local" ? "Local" : draw.machine}`} · ${countWord(sessions.length, "worker")}`,
		navigation: {
			label: "Workers",
			/* The sidebar's dot is the page's (`dotOf`): a parent amber for a
			   child's ask is amber in the tree too (review 2.4). */
			rows: authoredRowsOf(tops),
		},
		/* ⌘K's rows say their state and age (CK-03); the sidebar's stay short. */
		search: [{ label: "Workers", rows: placed.map((row) => workerSearchRow(row, now)) }, { label: NEW_WORKER_DESK, rows: [newWorkerRow(sessions)] }],
	};
}

/** New worker's own row: the draft that stands, else the desk that asks for one — so the draft's tab is "New worker" from the press on. */
const newWorkerRow = (sessions: Parameters<StationPresenter<WorkerRegion | null>>[0]["sessions"]): StationSearchRow => {
	const draft = [...sessions].reverse().find((session) => session.unlisted === true);
	return { id: NEW_WORKER_DESK, title: NEW_WORKER_DESK, keywords: ["draft", "start"], target: { desk: draft === undefined ? NEW_WORKER_DESK : sessionKey(draft.id) } };
};

/** The sidebar's rows as the page draws them: a Worker's row, its sub-Workers after it; the shell nests each by the roster's lineage. */
const authoredRowsOf = (rows: readonly WorkerRow[], seen: Set<string> = new Set()): StationNavigationRow[] =>
	rows.flatMap((row): StationNavigationRow[] => {
		if (row.sessionId === null || seen.has(row.sessionId)) return [];
		seen.add(row.sessionId);
		return [{ id: row.sessionId, sessionId: row.sessionId, title: row.name, state: dotOf(row), target: { desk: sessionKey(row.sessionId) } }, ...authoredRowsOf(row.children, seen)];
	});
