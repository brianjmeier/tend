import { sessionKey, type StationNavigationRow, type StationPresenter, type StationSearchRow } from "tend/kit";
import type { WorkerRegion } from "./controller";
import { clip, countWord } from "./lib/text";
import { NEW_WORKER_DESK } from "./new-worker";
import { presentWorkers } from "./presentation";
import { workersScreen } from "./view-model";
import { ageOf, dotOf, topRowsOf, type WorkerRow } from "./view-model-rows";

const SEARCH_LINE_LIMIT = 72;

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

export function presentProfileWorkers(
	props: Parameters<StationPresenter<WorkerRegion | null>>[0],
): ReturnType<StationPresenter> {
	const { draw, sessions, now } = props;
	const tops = topRowsOf(workersScreen(draw, sessions), draw?.workers ?? [], sessions, {}, {}, now, draw?.login ?? null, []);
	const rows = flatten(tops);
	const seen = new Set<string>();
	const placed = rows.flatMap((row): (WorkerRow & { sessionId: string })[] => {
		if (row.sessionId === null || seen.has(row.sessionId)) return [];
		seen.add(row.sessionId);
		return [{ ...row, sessionId: row.sessionId }];
	});
	return {
		...presentWorkers({ draw, sessions, now }),
		subtitle: `Work${draw?.machine === undefined ? "" : ` · ${draw.machine === "local" ? "Local" : draw.machine}`} · ${countWord(sessions.length, "worker")}`,
		navigation: {
			label: "Workers",
			rows: authoredRowsOf(tops),
		},
		search: [{ label: "Workers", rows: placed.map((row) => workerSearchRow(row, now)) }, { label: NEW_WORKER_DESK, rows: [newWorkerRow(sessions)] }],
	};
}

const newWorkerRow = (sessions: Parameters<StationPresenter<WorkerRegion | null>>[0]["sessions"]): StationSearchRow => {
	const draft = [...sessions].reverse().find((session) => session.unlisted === true);
	return { id: NEW_WORKER_DESK, title: NEW_WORKER_DESK, keywords: ["draft", "start"], target: { desk: draft === undefined ? NEW_WORKER_DESK : sessionKey(draft.id) } };
};

const authoredRowsOf = (rows: readonly WorkerRow[], seen: Set<string> = new Set()): StationNavigationRow[] =>
	rows.flatMap((row): StationNavigationRow[] => {
		if (row.sessionId === null || seen.has(row.sessionId)) return [];
		seen.add(row.sessionId);
		return [{ id: row.sessionId, sessionId: row.sessionId, title: row.name, state: dotOf(row), target: { desk: sessionKey(row.sessionId) } }, ...authoredRowsOf(row.children, seen)];
	});
