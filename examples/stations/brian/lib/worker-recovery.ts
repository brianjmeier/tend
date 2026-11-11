import { createHash } from "node:crypto";
import { titleFromDisplayName } from "./display-name";
import { messageOf } from "./errors";
import { diagnosticText, itemOf, resultFromTranscript, type WorkerResult, type WorkerTranscript } from "./worker-diagnostics";
import { supervisesThrough } from "./worker-ancestry";
import { logLineOf } from "./worker-log-lines";
import { isRetired } from "./worker-lifecycle";
import type { RosterEntry, WorkerOrigin, WorkerRoster } from "./worker-roster";
import { answeredGone } from "./session-gone";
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

type LogWindow = { limit: number; start: number; end: number; cursorAt: (index: number) => string };

const anchorOf = (snapshot: WorkerTranscript, index: number): string => {
	if (index === 0) return "start";
	const item = itemOf(snapshot.items[index - 1]);
	return createHash("sha1").update(JSON.stringify([item.role, item.at ?? null])).digest("hex").slice(0, 12);
};

const logWindowOf = (
	snapshot: WorkerTranscript,
	input: { cursor?: string; limit?: number },
): LogWindow | undefined => {
	const epoch = String(snapshot.epoch ?? 0);
	const cursorAt = (index: number): string => `${epoch}:${String(index)}:${anchorOf(snapshot, index)}`;
	const limit = input.limit ?? 20;
	if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50)
		throw new Error("Log limit must be between 1 and 50.");
	const newest = Math.max(0, snapshot.items.length - limit);
	if (!input.cursor) return { limit, start: newest, end: Math.min(newest + limit, snapshot.items.length), cursorAt };
	const match = /^(\d+):(\d+):(\w+)$/.exec(input.cursor);
	if (!match || match[1] !== epoch) return undefined;
	const start = Number(match[2]);
	if (!Number.isSafeInteger(start)) throw new Error("Invalid log cursor.");
	if (start > snapshot.items.length || anchorOf(snapshot, start) !== match[3]) return undefined;
	return { limit, start, end: Math.min(start + limit, snapshot.items.length), cursorAt };
};

export type RosterBriefLine = {
	workerId: string;
	sessionId: string | null;
	title: string;
	state: WorkerState;
	tickets: string[];
	supervisor: string | null;
	lastChangedAt: string | null;
};

export type RosterBrief = {
	workers: RosterBriefLine[];
	total: number;
	next: string | null;
	archived: number;
	detail: string;
	ungrouped: string[];
};

export const ROSTER_DETAIL =
	"Inspect one Worker by workerId for its goal, workspace, result and mail; archived Workers answer the same way.";

const TITLE_CAP = 80;
export const ROSTER_PAGE = 50;

const pageStartOf = (page: string | null): number => {
	if (page === null) return 0;
	const start = Number(page);
	if (!Number.isSafeInteger(start) || start < 0) throw new Error(`The page ${page} is not one the roster answered; pass its \`next\`.`);
	return start;
};
const MAX_WAIT_MS = 45_000;
const CANCELLED_CLONE_KEPT = "The Worker was cancelled; its clone stays for a look or a retry.";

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

export type RosterPeer = { stationId: string; entries: readonly RosterEntry[] };

type Reader = Extract<WorkerOrigin, { kind: "user" | "session" }>;

type Found = { entry: RosterEntry; standsIn: string | null; members: readonly RosterEntry[] };

const readsWholeRoster = (ctx: WorkerStation, reader: Reader): boolean =>
	reader.kind === "user" || ctx.sessions.some((session) => session.id === reader.sessionId);

type Named = { id: string; keys: (worker: WorkerSummary) => readonly (string | null)[] };

const namedBy = (id: string | undefined, keys: Named["keys"]): Named | undefined =>
	id === undefined ? undefined : { id, keys };

const resolveNamed = (workers: readonly WorkerSummary[], { id, keys }: Named): WorkerSummary[] => {
	const exact = workers.filter((worker) => keys(worker).includes(id));
	const found = exact.length > 0 ? exact : workers.filter((worker) => keys(worker).some((key) => key?.startsWith(id) === true));
	if (found.length === 0) throw new Error(`No Worker you can inspect has the id ${id}.`);
	if (found.length > 1)
		throw new Error(`${id} names more than one Worker: ${found.map((worker) => worker.slot).join(", ")}. Pass more of its workerId.`);
	return found;
};

export const createWorkerRecovery = ({
	roster,
	peerRosters,
	now,
	standingProjection,
	dropMonitors,
	launches: { admitted, scheduleLaunch },
}: {
	roster: WorkerRoster;
	dropMonitors(slot: string): Promise<void>;
	peerRosters(): Promise<readonly RosterPeer[]>;
	now: () => string;
	standingProjection(ctx: WorkerStation): Promise<WorkersProjection>;
	launches: Pick<WorkerLaunches, "admitted" | "scheduleLaunch">;
}) => {
	const seenBy = (ctx: WorkerStation, reader: Reader, workers: readonly WorkerSummary[]) => (worker: WorkerSummary): boolean =>
		readsWholeRoster(ctx, reader) || (reader.kind === "session" && supervisesThrough(workers, worker, reader.sessionId));

	const inspect = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { workerId?: string; slot?: string; sessionId?: string; root?: string; ticket?: string },
		reader: Reader,
		standing?: WorkersProjection,
	): Promise<{ workers: WorkerSummary[]; ungrouped: string[] }> => {
		const projection = standing ?? await standingProjection(ctx);
		const visible = new Set(ctx.sessions.map((session) => session.id));
		const seen = seenBy(ctx, reader, projection.workers);
		const named = [
			namedBy(input.workerId, (worker) => [worker.slot, worker.sessionId]),
			namedBy(input.slot, (worker) => [worker.slot]),
			namedBy(input.sessionId, (worker) => [worker.sessionId]),
		].filter((name): name is Named => name !== undefined);
		const matching = projection.workers.filter(
			(worker) =>
				seen(worker) &&
				(input.root === undefined || worker.root === input.root) &&
				(input.ticket === undefined || worker.tickets.includes(input.ticket.toUpperCase())),
		);
		const selected = named.reduce(resolveNamed, matching);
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

	const rosterBrief = async (ctx: WorkerStation, { root, page }: { root: string | null; page: string | null }, reader: Reader): Promise<RosterBrief> => {
		const projection = await standingProjection(ctx);
		const sessions = new Map(ctx.sessions.map((session) => [session.id, session]));
		const seen = seenBy(ctx, reader, projection.workers);
		const members = projection.workers.filter((worker) => seen(worker) && (root === null || worker.root === root));
		const start = pageStartOf(page);
		const end = start + ROSTER_PAGE;
		return {
			workers: members.slice(start, end).map((worker) => ({
				workerId: worker.slot,
				sessionId: worker.sessionId,
				title: titleOf(worker, worker.sessionId === null ? undefined : sessions.get(worker.sessionId)),
				state: worker.state,
				tickets: worker.tickets,
				supervisor: worker.supervisor,
				lastChangedAt: lastChangeOf(worker),
			})),
			total: members.length,
			next: end < members.length ? String(end) : null,
			archived: members.filter((worker) => worker.state === "archived").length,
			detail: ROSTER_DETAIL,
			ungrouped: projection.ungrouped,
		};
	};

	const located = async (workerId: string): Promise<Found> => {
		const own = await roster.entries();
		const peers = await peerRosters();
		const members = [...own, ...peers.flatMap((peer) => peer.entries)];
		const named = (entry: RosterEntry): boolean => entry.slot === workerId || entry.sessionId === workerId;
		const here = own.find(named);
		if (here !== undefined) return { entry: here, standsIn: null, members };
		for (const peer of peers) {
			const there = peer.entries.find(named);
			if (there !== undefined) return { entry: there, standsIn: peer.stationId, members };
		}
		const archived = await roster.archivedOf(workerId);
		if (archived !== undefined) return { entry: archived, standsIn: null, members: [...members, archived] };
		throw new Error(`No Worker has the id ${workerId}.`);
	};

	const yours = async (workerId: string, caller: Reader): Promise<Found> => {
		const found = await located(workerId);
		if (caller.kind === "session" && !supervisesThrough(found.members, found.entry, caller.sessionId))
			throw new Error(`Worker ${found.entry.slot} is not in your tree: only the session that delegated it, or a session above that one, reaches it.`);
		return found;
	};

	const readableWorker = async (workerId: string, caller: Reader): Promise<Found> => {
		const found = await yours(workerId, caller);
		if (isRetired(found.entry) && found.entry.sessionId === undefined)
			throw new Error(`Worker ${found.entry.slot} was archived before it had a session; there is nothing to read.`);
		return found;
	};

	const controllableWorker = async (tend: WorkerTend, workerId: string, caller: Reader): Promise<RosterEntry> => {
		const { entry, standsIn } = await yours(workerId, caller);
		if (standsIn !== null)
			throw new Error(`Worker ${entry.slot} stands in ${standsIn}; cancel, retry or archive it with actions.${standsIn}.`);
		if (entry.archived === true) throw new Error(`Worker ${entry.slot} is archived; there is nothing left to control.`);
		if (entry.departed === true) throw new Error(`Worker ${entry.slot} has left this station; control it where it stands now.`);
		if (entry.sessionId !== undefined && tend.sessions.await !== undefined && await answeredGone(tend.sessions.await, entry.sessionId))
			throw new Error(`Worker ${entry.slot}'s session is gone; there is nothing left to control.`);
		return entry;
	};

	const cancelledOf = async (workerId: string, caller: Reader): Promise<RosterEntry | undefined> => {
		const { entry, standsIn } = await yours(workerId, caller);
		return standsIn === null && entry.archived === true && entry.cancelledAt !== undefined ? entry : undefined;
	};

	const askedWhereItStands = (tend: WorkerTend, standsIn: string, verb: "logs" | "wait", input: Record<string, unknown>, caller: Reader): Promise<unknown> => {
		if (caller.kind !== "session") throw new Error(`This Worker stands in ${standsIn}; read it with actions.${standsIn}.${verb}.`);
		return tend.actions.invoke({ as: caller.sessionId, operation: `actions.${standsIn}.${verb}`, input });
	};

	const logsOf = async (
		tend: WorkerTend,
		entry: RosterEntry,
		input: { workerId: string; cursor?: string; limit?: number; full?: boolean },
	) => {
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
			const { limit, start, end, cursorAt } = window;
			return {
				status: "ok" as const,
				workerId: entry.slot,
				sessionId: entry.sessionId,
				...(hasSettled(snapshot)
					? { result: resultFromTranscript(snapshot, now(), entry.completionReported) }
					: {}),
				items: snapshot.items.slice(start, end).map((item, offset) => ({ index: start + offset, ...logLineOf(item, input.full === true) })),
				previousCursor: start > 0 ? cursorAt(Math.max(0, start - limit)) : null,
				nextCursor: cursorAt(end),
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

	const logs = async (
		tend: WorkerTend,
		_ctx: WorkerStation,
		input: { workerId: string; cursor?: string; limit?: number; full?: boolean },
		caller: Reader,
	): ReturnType<typeof logsOf> => {
		const { entry, standsIn } = await readableWorker(input.workerId, caller);
		if (standsIn === null) return logsOf(tend, entry, input);
		return askedWhereItStands(tend, standsIn, "logs", input, caller) as ReturnType<typeof logsOf>;
	};

	const cancel = async (
		tend: WorkerTend,
		_ctx: WorkerStation,
		input: { workerId: string },
		caller: Reader,
	) => {
		const ended = await cancelledOf(input.workerId, caller);
		if (ended?.sessionId !== undefined)
			return { status: "stopped" as const, workerId: ended.slot, sessionId: ended.sessionId };
		const entry = await controllableWorker(tend, input.workerId, caller);
		const sessionId = entry.sessionId;
		if (!sessionId)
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
		const at = now();
		await roster.patch(entry.slot, (e) => ({
			...e,
			cancelledAt: at,
			cancelRequestedAt: at,
			cloneRetention: e.cloneRetention ?? { at, reason: CANCELLED_CLONE_KEPT },
		}));
		const snapshot = await tend.sessions.transcript({ id: sessionId });
		if (!hasSettled(snapshot)) await tend.sessions.abort(sessionId);
		const observed = hasSettled(snapshot) ? snapshot : await tend.sessions.transcript({ id: sessionId });
		const stopped = hasSettled(observed);
		await tend.sessions.archive(sessionId);
		await dropMonitors(entry.slot);
		await roster.patch(entry.slot, (e) => ({
			...e,
			archived: true,
			...(stopped ? { result: { status: "cancelled" as const, at: now(), summary: "Worker stopped after cancellation." } } : {}),
		}));
		return {
			status: stopped ? ("stopped" as const) : ("cancelling" as const),
			workerId: entry.slot,
			sessionId,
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

	const waitOn = async (
		tend: WorkerTend,
		entry: RosterEntry,
		input: { workerId: string; timeoutMs?: number },
		timing: WaitTiming,
	) => {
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

	const wait = async (
		tend: WorkerTend,
		_ctx: WorkerStation,
		input: { workerId: string; timeoutMs?: number },
		caller: Reader,
		timing: WaitTiming,
	): ReturnType<typeof waitOn> => {
		const { entry, standsIn } = await readableWorker(input.workerId, caller);
		if (standsIn === null) return waitOn(tend, entry, input, timing);
		return askedWhereItStands(tend, standsIn, "wait", input, caller) as ReturnType<typeof waitOn>;
	};

	const retry = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { workerId: string; model?: string; thinkingLevel?: string },
		caller: Reader,
	) => {
		const entry = (await cancelledOf(input.workerId, caller)) ?? await controllableWorker(tend, input.workerId, caller);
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

	return { inspect, rosterBrief, controllableWorker, logs, cancel, wait, retry };
};

export type WorkerRecovery = ReturnType<typeof createWorkerRecovery>;
