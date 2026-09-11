import { sessionKey, type ContextPresenter } from "tend/kit";
import type { WorkersProjection } from "./controller";
import type { ProfileSelection } from "./lib/profile-display";
import { presentWorkers } from "./presentation";
import { workersScreen, type ScreenSession } from "./view-model";
import { topRowsOf, type WorkerRow } from "./view-model-rows";

/** The context keeps custody of both profiles' sessions. Only its active
 * profile is listed; switching never archives, kills, or moves a session. */
export function scopeProfileWorkers<T extends ScreenSession, D extends WorkersProjection>(
	draw: D | null,
	allSessions: readonly T[],
	selection: ProfileSelection,
): { draw: D | null; sessions: T[] } {
	const sessions = allSessions.filter((session) =>
		session.machine !== undefined && (selection.mode === "personal" ? session.machine === "local" : session.machine !== "local"),
	);
	if (draw === null) return { draw, sessions };
	const visible = new Set(sessions.map((session) => session.id));
	const excluded = new Set(allSessions.filter((session) => !visible.has(session.id)).map((session) => session.id));
	const workers = draw.workers.filter((worker) => worker.sessionId === null || !excluded.has(worker.sessionId));
	const slots = new Set(workers.map((worker) => worker.slot));
	const excludedSlots = new Set(draw.workers.filter((worker) => !slots.has(worker.slot)).map((worker) => worker.slot));
	return {
		sessions,
		draw: {
			...draw,
			workers,
			groups: draw.groups.map((group) => ({ ...group, members: group.members.filter((member) => slots.has(member.slot)) })).filter((group) => group.members.length > 0),
			ungrouped: draw.ungrouped.filter((id) => visible.has(id)),
			cleanupFailures: draw.cleanupFailures.filter((failure) => !excludedSlots.has(failure.slot)),
		},
	};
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
	props: Parameters<ContextPresenter<WorkersProjection | null>>[0],
	selection: ProfileSelection,
): ReturnType<ContextPresenter> {
	const { draw, sessions } = scopeProfileWorkers(props.draw, props.sessions, selection);
	const rows = flatten(topRowsOf(workersScreen(draw, sessions), draw?.workers ?? [], sessions));
	const seen = new Set<string>();
	return {
		...presentWorkers({ draw, sessions }),
		subtitle: `${selection.mode === "personal" ? "Personal · This Mac" : "Work · Devbox"} · ${sessions.length} ${sessions.length === 1 ? "worker" : "workers"}`,
		navigation: {
			label: "Workers",
			rows: rows.flatMap((row) => {
				if (row.sessionId === null || seen.has(row.sessionId)) return [];
				seen.add(row.sessionId);
				return [{ id: row.sessionId, sessionId: row.sessionId, title: row.name, state: row.life, target: { desk: sessionKey(row.sessionId) } }];
			}),
		},
	};
}
