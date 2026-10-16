import { sessionKey, type StationPresenter, type StationSearchRow } from "tend/kit";
import type { WorkerRegion } from "./controller";
import { clip, countWord } from "./lib/text";
import { NEW_WORKER_DESK } from "./new-worker";
import { presentWorkers } from "./presentation";
import { workersScreen } from "./view-model";
import { ageOf, attentionOf, dotOf, topRowsOf, workInboxOf, type WorkerRow } from "./view-model-rows";
import { navigationOf, type Filed, type NavigationRow, type NavigationRowSeed } from "./lib/inbox";
import { projectDeskTarget, type Project } from "./lib/projects";
import { isLeadSession } from "./lib/lead-slot";
import { isOpenDraft } from "./lib/draft-session";
import { LEAD_REF } from "./lead-ref";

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
		keywords: [...row.chips.map((chip) => chip.text), ...(row.branch === null ? [] : [row.branch]), ...(row.machine === null ? [] : [row.machine]), ...(row.ticket === null ? [] : [row.ticket]), ...(row.project === null ? [] : [row.project.name])],
		target: { desk: sessionKey(row.sessionId) },
	};
};

const flatten = (rows: readonly WorkerRow[]): WorkerRow[] => rows.flatMap((row) => [row, ...flatten(row.children)]);

export function presentProfileWorkers(
	props: Parameters<StationPresenter<WorkerRegion | null>>[0],
): ReturnType<StationPresenter> {
	const { draw, now } = props;
	const sessions = props.sessions.filter((session) => !isLeadSession(session, LEAD_REF));
	const tops = topRowsOf(workersScreen(draw, sessions), draw?.workers ?? [], sessions, {}, now, draw?.login ?? null, [], draw?.filed ?? {});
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
			rows: workerNavigationOf(tops, draw?.projects ?? [], draw?.backlog ?? null),
		},
		search: [{ label: "Workers", rows: placed.map((row) => workerSearchRow(row, now)) }, { label: NEW_WORKER_DESK, rows: [newWorkerRow(sessions)] }],
	};
}

const newWorkerRow = (sessions: Parameters<StationPresenter<WorkerRegion | null>>[0]["sessions"]): StationSearchRow => {
	const draft = [...sessions].reverse().find(isOpenDraft);
	return { id: NEW_WORKER_DESK, title: NEW_WORKER_DESK, keywords: ["draft", "start"], target: { desk: draft === undefined ? NEW_WORKER_DESK : sessionKey(draft.id) } };
};

const isPlaced = (row: WorkerRow): row is WorkerRow & { sessionId: string } => row.sessionId !== null;

const seedOf = (row: WorkerRow & { sessionId: string }) => ({ id: row.sessionId, sessionId: row.sessionId, title: row.name, target: { desk: sessionKey(row.sessionId) } });

/** What needs Brian or runs, filed like the page; a project row opens
 *  Backlog's desk for it, its first Worker on a draw that names no Backlog
 *  station, and a Worker shown for a sub-Worker's sake wears the tree's
 *  dot. Sub-Workers that need Brian or run follow their Worker with no parent
 *  of their own: the sidebar nests them by the session tree. */
export const workerNavigationOf = (tops: readonly WorkerRow[], projects: readonly Project[], backlog: string | null): NavigationRow[] => {
	const placed = tops.filter(isPlaced);
	const bySession = new Map(placed.map((row) => [row.sessionId, row]));
	const seen = new Set<string>();
	const shownUnder = (row: WorkerRow): NavigationRow[] =>
		row.children.flatMap((child): NavigationRow[] => {
			const inner = shownUnder(child);
			if (!isPlaced(child) || seen.has(child.sessionId) || attentionOf(child) === "idle") return inner;
			seen.add(child.sessionId);
			return [{ ...seedOf(child), state: dotOf(child) }, ...inner];
		});
	const rootSeed = ({ item, attention }: Filed<WorkerRow>) => {
		const seed = seedOf(item as WorkerRow & { sessionId: string });
		return attentionOf(item) === attention ? { ...seed, state: dotOf(item) } : seed;
	};
	const projectTarget = (project: Project, first: NavigationRowSeed) => (backlog === null ? first.target : projectDeskTarget(project, backlog));
	return navigationOf(workInboxOf(placed, projects), rootSeed, projectTarget).flatMap((row) => {
		const top = bySession.get(row.id);
		if (top === undefined) return [row];
		if (seen.has(top.sessionId)) return [];
		seen.add(top.sessionId);
		return [row, ...shownUnder(top)];
	});
};
