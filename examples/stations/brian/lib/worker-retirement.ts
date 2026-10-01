/**
 * A Worker's end. The one archive verb every path runs through — a
 * supervisor's clearSettled, the user's stopTree — and the Worker's own
 * `done` word.
 */
import { messageOf } from "./errors";
import { createWorkerLifecycle } from "./worker-lifecycle";
import { grouped, projectWorkers, type WorkerSummary, type WorkersProjection } from "./worker-projection";
import type { WorkerRecovery } from "./worker-recovery";
import type { WorkerOrigin, WorkerRole, WorkerRoster } from "./worker-roster";
import type { WorkerStation, WorkerTend } from "./worker-tend";

/** A background Worker's word goes to its supervisor, as mail. */
export const BACKGROUND_DONE_REFUSAL =
	'A background Worker reports to its supervisor with sessions.send { delivery: "queue" }, not done; done is the frontline Worker\'s word to the person.';

export type WorkerLifecycle = ReturnType<typeof createWorkerLifecycle<WorkerTend>>;

export const createWorkerRetirement = ({
	roster,
	now,
	lifecycle,
	projectionFor,
	recovery: { ownedWorker },
}: {
	roster: WorkerRoster;
	now: () => string;
	lifecycle: WorkerLifecycle;
	projectionFor(tend: WorkerTend, ctx: WorkerStation, standing: WorkersProjection | undefined): Promise<WorkersProjection>;
	recovery: Pick<WorkerRecovery, "ownedWorker">;
}) => {
	/** The one name an archive goes by: a workerId resolves through ownership
	 *  to the session it has or the slot it stands in; else exactly one of the two. */
	const archiveNameOf = async (
		ctx: WorkerStation,
		input: { workerId?: string; sessionId?: string; slot?: string },
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	): Promise<{ sessionId?: string; slot?: string }> => {
		if (input.workerId !== undefined) {
			if (input.slot !== undefined || input.sessionId !== undefined)
				throw new Error("Name one workerId, session id, or slot.");
			const entry = await ownedWorker(ctx, input.workerId, requestedBy);
			return entry.sessionId ? { sessionId: entry.sessionId } : { slot: entry.slot };
		}
		if ((input.sessionId === undefined) === (input.slot === undefined)) {
			throw new Error("Archive one Worker: name either its session id or its slot.");
		}
		return input;
	};

	/**
	 * The approved end of a background goal: report, natural rest, explicit
	 * archive. Archive runs through the one public verb, so the hook does
	 * safe cleanup, retaining the clone and its reason when local work or a
	 * filesystem failure prevents reclamation.
	 */
	const archive = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { workerId?: string; sessionId?: string; slot?: string },
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }> = {
			kind: "user",
		},
		standing?: WorkersProjection,
	): Promise<{ slot: string; sessionId: string | null; role: WorkerRole }> => {
		const named = await archiveNameOf(ctx, input, requestedBy);
		const projection = await projectionFor(tend, ctx, standing);
		const worker = projection.workers.find(
			(candidate) =>
				grouped(candidate.state) &&
				(named.sessionId === undefined
					? candidate.slot === named.slot
					: candidate.sessionId === named.sessionId),
		);
		if (worker === undefined) {
			throw new Error("That session is not a Worker this station can archive.");
		}
		if (requestedBy.kind === "session" && named.sessionId === undefined && !(worker.state === "failed" && worker.sessionId === null)) {
			throw new Error("A Worker supervisor must name its child's session id unless the launch failed before creating a session.");
		}
		if (
			requestedBy.kind === "session" &&
			(worker.role !== "background" || worker.supervisor !== requestedBy.sessionId)
		) {
			throw new Error("A Worker supervisor can archive only its own direct background child.");
		}
		if (requestedBy.kind === "session" && worker.state !== "returned" && !(worker.state === "failed" && worker.sessionId === null)) {
			throw new Error(
				`A Worker supervisor can archive its child only after it has returned; this Worker is ${worker.state}.`,
			);
		}
		if (worker.sessionId === null) {
			// A delegation whose spawn was lost: there is no session to archive,
			// only the clone it had already prepared.
			await lifecycle.discardPending(tend, worker.slot);
		} else {
			await tend.sessions.archive(worker.sessionId);
		}
		return { slot: worker.slot, sessionId: worker.sessionId, role: worker.role };
	};

	/**
	 * The Worker's own word that its work is finished. Only the session itself
	 * may say so; the word stands — replaced by a later one — until the person
	 * hands its PR to the PRs station or the record leaves. Nothing here ends
	 * the session: that is their call, made on the page.
	 */
	const done = async (
		ctx: WorkerStation,
		input: { summary: string; pr?: number },
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	): Promise<{ recorded: true; pr: number | null; message: string }> => {
		if (requestedBy.kind !== "session") throw new Error("Only a Worker says its own work is done.");
		const summary = input.summary.trim();
		if (summary.length === 0) throw new Error("Say what was done, in a sentence.");
		const pr = input.pr ?? null;
		if (pr !== null && !(Number.isSafeInteger(pr) && pr > 0)) throw new Error("Name the pull request by its number.");
		if (!ctx.sessions.some((session) => session.id === requestedBy.sessionId)) throw new Error("The calling session must belong to this station.");
		const entries = await roster.entries();
		const entry = entries.find((candidate) => candidate.sessionId === requestedBy.sessionId && candidate.archived !== true);
		if (entry === undefined) throw new Error("The calling session is not a Worker of this station.");
		if (entry.role === "background") throw new Error(BACKGROUND_DONE_REFUSAL);
		await roster.patch(entry.slot, (current) => ({ ...current, done: { at: now(), summary, pr } }));
		return {
			recorded: true,
			pr,
			message: pr === null
				? "Recorded. End your turn and wait: the person decides what comes next."
				: `Recorded. End your turn and wait: the person decides whether this session babysits PR #${pr}, carries on, or is archived.`,
		};
	};

	/** Archive settled direct children through the ordinary lifecycle path. */
	const clearSettled = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { parentSessionId?: string },
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	): Promise<{
		cleared: string[];
		skipped: Array<{ workerId: string; reason: string }>;
		failures: Array<{ workerId: string; message: string }>;
	}> => {
		if (requestedBy.kind === "session" && input.parentSessionId !== undefined && input.parentSessionId !== requestedBy.sessionId) {
			throw new Error("A Worker may clear only its own settled background children.");
		}
		const parent = requestedBy.kind === "session" ? requestedBy.sessionId : input.parentSessionId;
		if (parent === undefined || !ctx.sessions.some((session) => session.id === parent)) {
			throw new Error("Name a parent session visible in this station.");
		}
		/* Cleanup observes the roster without running notification/wake reconciliation. */
		const projection = projectWorkers(await roster.entries(), ctx.sessions);
		const children = projection.workers.filter((worker) => worker.role === "background" && grouped(worker.state));
		const cleared: string[] = [];
		const skipped: Array<{ workerId: string; reason: string }> = [];
		const failures: Array<{ workerId: string; message: string }> = [];
		const isSettledTree = (worker: WorkerSummary, seen = new Set<string>()): boolean => {
			if (worker.state === "failed" && worker.sessionId === null) return true;
			if (worker.state !== "returned" || worker.sessionId === null || seen.has(worker.slot)) return false;
			seen.add(worker.slot);
			return children.filter((child) => child.supervisor === worker.sessionId).every((child) => isSettledTree(child, seen));
		};
		const own = children.filter((child) => child.supervisor === parent);
		for (const worker of own.filter((child) => !isSettledTree(child))) {
			skipped.push({ workerId: worker.slot, reason: "The Worker or one of its background descendants has not returned." });
		}
		for (const worker of own.filter((child) => isSettledTree(child))) {
			try {
				await archive(tend, ctx, worker.sessionId === null ? { slot: worker.slot } : { sessionId: worker.sessionId }, requestedBy, projection);
				cleared.push(worker.slot);
			} catch (error) {
				failures.push({ workerId: worker.slot, message: messageOf(error) });
			}
		}
		return { cleared, skipped, failures };
	};

	/**
	 * User-only emergency control: stop the visible background work in one
	 * tree, deepest-first, through the same archive verb. Frontline Workers in
	 * the tree are peers and are spared — ancestry never sweeps a peer.
	 */
	const stopTree = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { root: string },
		standing?: WorkersProjection,
	): Promise<{
		stopped: string[];
		spared: string[];
		failures: Array<{ slot: string; message: string }>;
	}> => {
		const projection = await projectionFor(tend, ctx, standing);
		const tree = projection.workers.filter(
			(worker) => worker.root === input.root && grouped(worker.state),
		);
		if (tree.length === 0) throw new Error("No visible Worker tree has that root.");
		const targets = tree
			.filter((worker) => worker.role === "background" && worker.sessionId !== null)
			.sort((left, right) => right.depth - left.depth);
		const stopped: string[] = [];
		const failures: Array<{ slot: string; message: string }> = [];
		for (const worker of targets) {
			try {
				await tend.sessions.archive(worker.sessionId!);
				stopped.push(worker.slot);
			} catch (error) {
				failures.push({ slot: worker.slot, message: messageOf(error) });
			}
		}
		return {
			stopped,
			spared: tree.filter((worker) => worker.role === "frontline").map((worker) => worker.slot),
			failures,
		};
	};
	return { archive, done, clearSettled, stopTree };
};
