import { sessionKey, type ContextPresenter, type ContextSearchRow } from "tend/kit";
import type { WorkersDraw, WorkersProjection } from "./controller";
import { clip } from "./lib/text";
import { presentWorkers } from "./presentation";
import { workersScreen, type ScreenSession } from "./view-model";
import { ageOf, dotOf, topRowsOf, type WorkerRow } from "./view-model-rows";
import { nodeLife, workflowKey } from "./lib/workflow-panel";
import type { WorkflowRecord } from "./lib/workflow-record";

/** How much of a row's hand line ⌘K's sub carries (CK-03). */
const SEARCH_LINE_LIMIT = 72;

/** A Worker's ⌘K row (CK-03): the same desk its sidebar row opens, with
 *  what the page's row says — the very word the row prints (`settled` ·
 *  `returned` · `needs you · 1 of 3`, one source, review 2 q5: ⌘K said
 *  "done" where the row said "settled"), its dot, its hand line clipped,
 *  its age — so the palette's sub reads `line · working · 14m`, never the
 *  bare context name. The chips are keywords: a branch finds its Worker. */
export const workerSearchRow = (row: WorkerRow & { sessionId: string }, now: number): ContextSearchRow => {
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

/** Work sessions are the Workers context's complete visible custody. */
export function scopeProfileWorkers<T extends ScreenSession, D extends WorkersProjection>(
	draw: D | null,
	allSessions: readonly T[],
): { draw: D | null; sessions: T[] } {
	return { draw, sessions: [...allSessions] };
}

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
	props: Parameters<ContextPresenter<WorkersDraw | null>>[0],
): ReturnType<ContextPresenter> {
	const { draw, sessions } = scopeProfileWorkers(props.draw, props.sessions);
	const now = Date.now();
	const rows = flatten(topRowsOf(workersScreen(draw, sessions), draw?.workers ?? [], sessions, {}, {}, now, draw?.login ?? null));
	const seen = new Set<string>();
	const placed = rows.flatMap((row): (WorkerRow & { sessionId: string })[] => {
		if (row.sessionId === null || seen.has(row.sessionId)) return [];
		seen.add(row.sessionId);
		return [{ ...row, sessionId: row.sessionId }];
	});
	return {
		...presentWorkers({ draw, sessions }),
		subtitle: `Work · Devbox · ${sessions.length} ${sessions.length === 1 ? "worker" : "workers"}`,
		navigation: {
			label: "Workers",
			/* The sidebar's dot is the page's (`dotOf`): a parent amber for a
			   child's ask is amber in the tree too (review 2.4). */
			rows: placed.map((row) => ({ id: row.sessionId, sessionId: row.sessionId, title: row.name, state: dotOf(row), target: { desk: sessionKey(row.sessionId) } })),
		},
		/* ⌘K's rows say their state and age (CK-03); the sidebar's stay short.
		   A workflow's nodes are rows too — the node's title over
		   `ephemeral · Worker` — so a node panel's tab is titled and ⌘K
		   reaches it; the sidebar leaves them
		   to the shell, which nests the owned contexts under their Worker. */
		search: [
			{ label: "Workers", rows: placed.map((row) => workerSearchRow(row, now)) },
			...workflowSearchRows((draw as { workflows?: readonly WorkflowRecord[] } | null)?.workflows, placed),
		],
	};
}

const workflowSearchRows = (workflows: readonly WorkflowRecord[] | undefined, placed: readonly (WorkerRow & { sessionId: string })[]): { label: string; rows: ContextSearchRow[] }[] => {
	const rows = (workflows ?? []).flatMap((record) => {
		const owner = placed.find((row) => row.sessionId === record.owner)?.name ?? record.owner;
		return record.nodes.map((node): ContextSearchRow => {
			const life = nodeLife(node);
			return {
				id: workflowKey(node.contextId),
				title: node.title,
				state: life.dot,
				word: life.word,
				subtitle: `ephemeral · ${owner}${node.occupants.length === 0 ? "" : ` · ${node.occupants.length} in`}`,
				keywords: [node.id, node.contextId, ...(node.model === undefined ? [] : [node.model])],
				target: { desk: workflowKey(node.contextId) },
			};
		});
	});
	return rows.length === 0 ? [] : [{ label: "Workflow nodes", rows }];
};
