import { partsTextOf } from "./conversation-naming";
import { titleFromDisplayName } from "./display-name";
import { messageOf } from "./errors";
import { diagnosticText, itemOf, resultFromTranscript, type WorkerResult, type WorkerTranscript } from "./worker-diagnostics";
import { isRetired } from "./worker-lifecycle";
import type { WorkerOrigin, WorkerRoster } from "./worker-roster";
import { mailSummary } from "./worker-mailbox";
import type { WorkerLaunches } from "./worker-launch";
import type { WorkerState, WorkerSummary, WorkersProjection } from "./worker-projection";
import type { WorkerSession, WorkerStation, WorkerTend } from "./worker-tend";

const hasSettled = (snapshot: Pick<WorkerTranscript, "status">): boolean =>
	snapshot.status === "idle" || snapshot.status === "exited";

export type WaitTiming = {
	readonly now: () => number;
	readonly pause: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
};

const WAIT_AGAIN_MS = 1_000;

type LogWindow = { version: string; limit: number; start: number; end: number };

const logWindowOf = (
	snapshot: WorkerTranscript,
	input: { cursor?: string; limit?: number },
): LogWindow | undefined => {
	const version = `${snapshot.epoch ?? 0}:${snapshot.revision ?? 0}`;
	const limit = input.limit ?? 20;
	if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50)
		throw new Error("Log limit must be between 1 and 50.");
	const newest = Math.max(0, snapshot.items.length - limit);
	if (!input.cursor) return { version, limit, start: newest, end: Math.min(newest + limit, snapshot.items.length) };
	const match = /^(\d+):(\d+):(\d+)$/.exec(input.cursor);
	if (!match || `${match[1]}:${match[2]}` !== version) return undefined;
	const start = Number(match[3]);
	if (!Number.isSafeInteger(start) || start > snapshot.items.length) throw new Error("Invalid log cursor.");
	return { version, limit, start, end: Math.min(start + limit, snapshot.items.length) };
};

const logLineOf = (row: unknown): { role: unknown; text: string } => {
	const item = itemOf(row);
	return {
		role: item.role,
		text: diagnosticText(partsTextOf(item.parts, true) || "[non-text event]"),
	};
};

export type RosterBriefLine = {
	workerId: string;
	sessionId: string | null;
	title: string;
	state: WorkerState;
	supervisor: string | null;
	lastChangedAt: string | null;
};

export type RosterBrief = {
	workers: RosterBriefLine[];
	archived: number;
	detail: string;
	ungrouped: string[];
};

export const ROSTER_DETAIL =
	"Inspect one Worker by workerId for its goal, workspace, result and mail; archived Workers answer the same way.";

const TITLE_CAP = 80;
const MAX_WAIT_MS = 45_000;

const headlineOf = (goal: string): string => {
	const line = Array.from(goal.trim().split("\n")[0]!);
	return line.length <= TITLE_CAP ? line.join("") : `${line.slice(0, TITLE_CAP - 1).join("")}…`;
};

const titleOf = (worker: WorkerSummary, session: WorkerSession | undefined): string =>
	session === undefined ? headlineOf(worker.goal) : titleFromDisplayName(session.displayName);

const lastChangeOf = (worker: WorkerSummary): string | null => {
	const moments = [
		worker.createdAt,
		worker.failure?.at,
		worker.outcome?.at,
		worker.result?.at,
		worker.cancelRequestedAt,
		worker.done?.at,
		worker.cloneRetention?.at,
	].filter((at): at is string => at !== undefined);
	return moments.length === 0 ? null : moments.reduce((latest, at) => (at > latest ? at : latest));
};

export const createWorkerRecovery = ({
	roster,
	now,
	standingProjection,
	launches: { admitted, scheduleLaunch },
}: {
	roster: WorkerRoster;
	now: () => string;
	standingProjection(ctx: WorkerStation): Promise<WorkersProjection>;
	launches: Pick<WorkerLaunches, "admitted" | "scheduleLaunch">;
}) => {
	const inspect = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { workerId?: string; slot?: string; sessionId?: string; root?: string } = {},
		standing?: WorkersProjection,
	): Promise<{ workers: WorkerSummary[]; ungrouped: string[] }> => {
		const projection = standing ?? await standingProjection(ctx);
		const visible = new Set(ctx.sessions.map((session) => session.id));
		const selected = projection.workers.filter(
			(worker) =>
				(input.workerId === undefined || worker.slot === input.workerId) &&
				(input.slot === undefined || worker.slot === input.slot) &&
				(input.sessionId === undefined || worker.sessionId === input.sessionId) &&
				(input.root === undefined || worker.root === input.root),
		);
		const settledResultOf = async (sessionId: string): Promise<WorkerResult> => {
			const turnEnd = ctx.sessions.find((session) => session.id === sessionId)?.conversation?.turnEnd;
			const snapshot = await tend.sessions.transcript({ id: sessionId });
			return resultFromTranscript(turnEnd === undefined ? snapshot : { ...snapshot, turnEnd }, now());
		};
		const enriched = async (worker: WorkerSummary, sessionId: string): Promise<WorkerSummary> => {
			const withMail = { ...worker, mail: await mailSummary(tend, sessionId) };
			if (worker.state !== "returned" && worker.state !== "resting") return withMail;
			try {
				const result = worker.result ?? await settledResultOf(sessionId);
				return { ...withMail, result, ...(result.error ? { lastError: result.error } : {}) };
			} catch {
				return withMail;
			}
		};
		const workers = await Promise.all(
			selected.map((worker) =>
				worker.sessionId !== null && visible.has(worker.sessionId)
					? enriched(worker, worker.sessionId)
					: Promise.resolve(worker),
			),
		);
		return { workers, ungrouped: projection.ungrouped };
	};

	const rosterBrief = async (ctx: WorkerStation, root: string | null): Promise<RosterBrief> => {
		const projection = await standingProjection(ctx);
		const sessions = new Map(ctx.sessions.map((session) => [session.id, session]));
		const members = projection.workers.filter((worker) => root === null || worker.root === root);
		const standing = members.filter((worker) => worker.state !== "archived");
		return {
			workers: standing.map((worker) => ({
				workerId: worker.slot,
				sessionId: worker.sessionId,
				title: titleOf(worker, worker.sessionId === null ? undefined : sessions.get(worker.sessionId)),
				state: worker.state,
				supervisor: worker.supervisor,
				lastChangedAt: lastChangeOf(worker),
			})),
			archived: members.length - standing.length,
			detail: ROSTER_DETAIL,
			ungrouped: projection.ungrouped,
		};
	};

	const ownedWorker = async (
		ctx: WorkerStation,
		workerId: string,
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	) => {
		const entry = (await roster.entries()).find(
			(e) => e.slot === workerId || e.sessionId === workerId,
		);
		if (
			!entry ||
			isRetired(entry) ||
			(entry.sessionId && !ctx.sessions.some((s) => s.id === entry.sessionId))
		)
			throw new Error("Worker is not visible in this station.");
		if (
			caller.kind === "session" &&
			(entry.role !== "background" || entry.supervisor !== caller.sessionId)
		)
			throw new Error("A supervisor may control only its own direct background child.");
		return entry;
	};

	const logs = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { workerId: string; cursor?: string; limit?: number },
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	) => {
		const entry = await ownedWorker(ctx, input.workerId, caller);
		if (!entry.sessionId)
			return {
				status: "pending" as const,
				workerId: entry.slot,
				items: [],
				...(entry.launchFailure === undefined ? {} : { failure: entry.launchFailure }),
			};
		try {
			const snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			const window = logWindowOf(snapshot, input);
			if (window === undefined)
				return {
					status: "cursor_expired" as const,
					workerId: entry.slot,
					message: "Transcript changed; read again without a cursor.",
				};
			const { version, limit, start, end } = window;
			return {
				status: "ok" as const,
				workerId: entry.slot,
				sessionId: entry.sessionId,
				...(hasSettled(snapshot)
					? { result: resultFromTranscript(snapshot, now(), entry.completionReported) }
					: {}),
				items: snapshot.items.slice(start, end).map((item, offset) => ({ index: start + offset, ...logLineOf(item) })),
				previousCursor: start > 0 ? `${version}:${Math.max(0, start - limit)}` : null,
				nextCursor: end < snapshot.items.length ? `${version}:${end}` : null,
			};
		} catch (error) {
			return {
				status: "unavailable" as const,
				code: "transcript_unavailable",
				retryable: true,
				workerId: entry.slot,
				message: diagnosticText(messageOf(error)),
			};
		}
	};

	const cancel = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { workerId: string },
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	) => {
		const entry = await ownedWorker(ctx, input.workerId, caller);
		if (!entry.sessionId)
			throw new Error(
				"Worker is still provisioning; inspect until a session exists before cancelling.",
			);
		if (!tend.sessions.abort)
			return {
				status: "unsupported" as const,
				code: "abort_unavailable",
				retryable: false,
				workerId: entry.slot,
			};
		const snapshot = await tend.sessions.transcript({ id: entry.sessionId });
		if (hasSettled(snapshot))
			return { status: "stopped" as const, workerId: entry.slot, sessionId: entry.sessionId };
		await tend.sessions.abort(entry.sessionId);
		await roster.patch(entry.slot, (e) => ({ ...e, cancelRequestedAt: now() }));
		const observed = await tend.sessions.transcript({ id: entry.sessionId });
		const stopped = hasSettled(observed);
		if (stopped)
			await roster.patch(entry.slot, (e) => ({
				...e,
				result: { status: "cancelled", at: now(), summary: "Worker stopped after cancellation." },
			}));
		return {
			status: stopped ? ("stopped" as const) : ("cancelling" as const),
			workerId: entry.slot,
			sessionId: entry.sessionId,
			observedStatus: observed.status,
		};
	};

	const awaitResting = async (
		sessionAwait: NonNullable<WorkerTend["sessions"]["await"]>,
		id: string,
		timeoutMs: number,
		timing: WaitTiming,
	): Promise<void> => {
		const deadline = timing.now() + timeoutMs;
		for (;;) {
			try {
				await sessionAwait({ session: { id, until: "resting" }, timeoutMs: deadline - timing.now() });
				return;
			} catch (error) {
				if (deadline - timing.now() <= WAIT_AGAIN_MS) throw error;
			}
			await timing.pause(WAIT_AGAIN_MS, undefined);
		}
	};

	const wait = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { workerId: string; timeoutMs?: number },
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
		timing: WaitTiming,
	) => {
		const entry = await ownedWorker(ctx, input.workerId, caller);
		const timeoutMs = input.timeoutMs ?? 30000;
		if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > MAX_WAIT_MS)
			throw new Error(`Wait timeout must be between 0 and ${String(MAX_WAIT_MS)} milliseconds; wait again for longer.`);
		if (!entry.sessionId)
			return {
				status: entry.launchFailure ? "failed" : "pending",
				workerId: entry.slot,
				...(entry.launchFailure === undefined ? {} : { failure: entry.launchFailure }),
			};
		try {
			let snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			if (!hasSettled(snapshot) && timeoutMs > 0) {
				if (!tend.sessions.await)
					return {
						status: "unsupported",
						code: "wait_unavailable",
						retryable: false,
						workerId: entry.slot,
						message:
							"Use actions.workers.inspect for a snapshot; completion is delivered to supervisor mail.",
					};
				await awaitResting(tend.sessions.await, entry.sessionId, timeoutMs, timing);
				snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			}
			const stopped = hasSettled(snapshot);
			return {
				status: stopped ? "returned" : "running",
				workerId: entry.slot,
				sessionId: entry.sessionId,
				...(stopped
					? { result: resultFromTranscript(snapshot, now(), entry.completionReported) }
					: {}),
			};
		} catch (error) {
			return {
				status: "unavailable",
				code: "wait_unavailable",
				retryable: true,
				workerId: entry.slot,
				message: diagnosticText(messageOf(error)),
				recovery:
					"Inspect the worker or await supervisor mail; do not repeatedly call an unavailable wait.",
			};
		}
	};

	const retry = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { workerId: string; model?: string; thinkingLevel?: string },
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	) => {
		const entry = await ownedWorker(ctx, input.workerId, caller);
		if (entry.sessionId) {
			const snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			if (!hasSettled(snapshot))
				throw new Error("Worker is still running. Cancel it and wait for stopped before retrying.");
		} else if (!entry.launchFailure)
			throw new Error("Worker is still provisioning; do not duplicate its launch.");
		const recipe = entry.recipe ?? entry.launch;
		if (!recipe || recipe.workspace.mode === "attached")
			throw new Error(
				"This legacy or attached Worker has no safely replayable recipe. Delegate explicitly.",
			);
		const goal = entry.archived === true ? (await roster.archivedGoalOf(entry.slot)) ?? entry.goal : entry.goal;
		const model = input.model ?? recipe.model;
		const level = input.thinkingLevel ?? recipe.thinkingLevel;
		const accepted = await admitted(
			tend,
			ctx,
			{
				role: entry.role,
				goal,
				origin: entry.origin,
				workspace: recipe.workspace,
				...(recipe.program === undefined ? {} : { program: recipe.program }),
				...(model ? { model } : {}),
				...(level ? { thinkingLevel: level } : {}),
				...(recipe.workflow === undefined ? {} : { workflow: recipe.workflow }),
			},
			entry.slot,
		);
		scheduleLaunch(tend, ctx, accepted.slot);
		return {
			status: "accepted" as const,
			workerId: accepted.slot,
			slot: accepted.slot,
			retryOf: entry.slot,
		};
	};

	return { inspect, rosterBrief, ownedWorker, logs, cancel, wait, retry };
};

export type WorkerRecovery = ReturnType<typeof createWorkerRecovery>;
