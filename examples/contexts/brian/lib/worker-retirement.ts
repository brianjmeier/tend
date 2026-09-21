/**
 * A Worker's end. The one archive verb every path runs through — a
 * supervisor's clearSettled, the user's stopTree, the person's clean-up press —
 * the Worker's own `done` word, the sweep of clones a retired Worker left,
 * and the clone inventory the page asks about.
 */
import { CLONE_RETENTION, couldNotVerify, type CloneRetention } from "./clone-retention";
import { messageOf } from "./errors";
import type { ManagedWorkspaces } from "./managed-workspaces";
import { cloneInUseOf, createWorkerLifecycle, isRetired, supervisedDescendants } from "./worker-lifecycle";
import { grouped, projectWorkers, type WorkerSummary, type WorkersProjection } from "./worker-projection";
import { ISOLATED_NAMESPACE } from "./worker-launch";
import type { WorkerRecovery } from "./worker-recovery";
import type { WorkerOrigin, WorkerRole, WorkerRoster } from "./worker-roster";
import type { WorkerContext, WorkerTend } from "./worker-tend";

/** One managed clone on disk, as the page asks about it: `clean` is the
 *  one word Reclaim acts on; `held` says a session still works in it, so no
 *  verb reaches it; `preserved` keeps it under Delete with its reason. */
export type CloneInventoryRow = { workerId: string; status: "clean" | "preserved" | "missing" | "held"; reason: string; fragment: string; checkout?: string };

export type WorkerLifecycle = ReturnType<typeof createWorkerLifecycle<WorkerTend>>;

export const createWorkerRetirement = ({
	roster,
	now,
	lifecycle,
	workspacesFor,
	reconcile,
	projectionFor,
	recovery: { ownedWorker },
}: {
	roster: WorkerRoster;
	now: () => string;
	lifecycle: WorkerLifecycle;
	workspacesFor(tend: WorkerTend, namespace: string): ManagedWorkspaces;
	reconcile(tend: WorkerTend, ctx: WorkerContext): Promise<WorkersProjection>;
	projectionFor(tend: WorkerTend, ctx: WorkerContext, standing: WorkersProjection | undefined): Promise<WorkersProjection>;
	recovery: Pick<WorkerRecovery, "ownedWorker">;
}) => {
	/** The one name an archive goes by: a workerId resolves through ownership
	 *  to the session it has or the slot it stands in; else exactly one of the two. */
	const archiveNameOf = async (
		ctx: WorkerContext,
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
		ctx: WorkerContext,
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
			throw new Error("That session is not a Worker this context can archive.");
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
	 * cleans the Worker up, hands its PR to the PRs context, or the record
	 * leaves. Nothing here ends the session: that is their call, made on the page.
	 */
	const done = async (
		ctx: WorkerContext,
		input: { summary: string; pr?: number },
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	): Promise<{ recorded: true; pr: number | null; message: string }> => {
		if (requestedBy.kind !== "session") throw new Error("Only a Worker says its own work is done.");
		const summary = input.summary.trim();
		if (summary.length === 0) throw new Error("Say what was done, in a sentence.");
		const pr = input.pr ?? null;
		if (pr !== null && !(Number.isSafeInteger(pr) && pr > 0)) throw new Error("Name the pull request by its number.");
		if (!ctx.sessions.some((session) => session.id === requestedBy.sessionId)) throw new Error("The calling session must belong to this context.");
		const entries = await roster.entries();
		const entry = entries.find((candidate) => candidate.sessionId === requestedBy.sessionId && candidate.archived !== true);
		if (entry === undefined) throw new Error("The calling session is not a Worker of this context.");
		await roster.patch(entry.slot, (current) => ({ ...current, done: { at: now(), summary, pr } }));
		return {
			recorded: true,
			pr,
			message: pr === null
				? "Recorded. End your turn and wait: the person decides whether this session is cleaned up or kept."
				: `Recorded. End your turn and wait: the person decides whether this session is cleaned up, kept to babysit PR #${pr}, or replaced by a fresh one on the PR.`,
		};
	};

	/** Archive settled direct children through the ordinary lifecycle path. */
	const clearSettled = async (
		tend: WorkerTend,
		ctx: WorkerContext,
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
			throw new Error("Name a parent session visible in this context.");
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
		ctx: WorkerContext,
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

	const clones = async (tend: WorkerTend, ctx: WorkerContext): Promise<{ clones: CloneInventoryRow[] }> => {
		const entries = await roster.entries();
		const isInUse = cloneInUseOf(entries, await lifecycle.heldCheckouts(), new Set(ctx.sessions.map((session) => session.id)));
		const workspaces = workspacesFor(tend, ISOLATED_NAMESPACE);
		const inventoried = async (slot: string): Promise<CloneInventoryRow> => {
			const entry = entries.find((candidate) => candidate.slot === slot);
			const checkout = entry?.workspace !== undefined && "cwd" in entry.workspace ? { checkout: entry.workspace.cwd } : {};
			const said = (status: CloneInventoryRow["status"], why: CloneRetention): CloneInventoryRow => ({ workerId: slot, status, reason: why.sentence, fragment: why.fragment, ...checkout });
			if (entry === undefined || !isRetired(entry) || entry.workspace?.mode !== "isolated") return said("preserved", CLONE_RETENTION.notOwned);
			if (isInUse(entry)) return said("held", CLONE_RETENTION.heldElsewhere);
			try {
				if (!workspaces.inspectCleanup) throw new Error("Clone inspection is unavailable.");
				return { workerId: slot, ...(await workspaces.inspectCleanup(slot)) };
			} catch (error) {
				return said("preserved", couldNotVerify(messageOf(error)));
			}
		};
		const inventory: CloneInventoryRow[] = [];
		for (const slot of await workspaces.list()) inventory.push(await inventoried(slot));
		return { clones: inventory };
	};

	/**
	 * the person's press on a Worker's done word — and the PRs lane's retire: the
	 * Worker and the background subworkers its archive takes along are marked
	 * `discardClone`, and the archive runs through the one lifecycle path,
	 * whose hook then takes each clone with its record, local work included —
	 * the work is on GitHub or nowhere it needs to be, as the Worker said. A
	 * clone another session still works in stays with that session, and the
	 * answer says so.
	 */
	const cleanUp = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { sessionId: string },
	): Promise<{ slot: string; removed: string[]; retained: Array<{ workerId: string; reason: string }> }> => {
		const projection = await reconcile(tend, ctx);
		const entries = await roster.entries();
		const worker = entries.find((entry) => entry.sessionId === input.sessionId && entry.archived !== true);
		if (worker === undefined) throw new Error("That session is not a Worker this context can clean up.");
		const tree = new Set([worker, ...supervisedDescendants(entries, input.sessionId, ctx.sessions)].map((entry) => entry.slot));
		await roster.mutate((current) => ({
			entries: current.map((entry) => (tree.has(entry.slot) ? { ...entry, discardClone: true as const } : entry)),
			result: undefined,
		}));
		await archive(tend, ctx, { sessionId: input.sessionId }, { kind: "user" }, projection);
		const after = (await roster.entries()).filter((entry) => tree.has(entry.slot));
		return {
			slot: worker.slot,
			removed: after.filter((entry) => entry.cloneRetention === undefined).map((entry) => entry.slot),
			retained: after.flatMap((entry) => (entry.cloneRetention === undefined ? [] : [{ workerId: entry.slot, reason: entry.cloneRetention.reason }])),
		};
	};

	/** Every clone an archived Worker of this roster still holds goes, local
	 *  work and all: the sweep a context whose work is all on its source (the
	 *  PRs lanes) runs, so a clone a Stop or a kill kept never waits for a fold. */
	const discardRetired = (tend: WorkerTend, ctx: WorkerContext) =>
		lifecycle.cleanupClones(tend, ctx.sessions, undefined, { discardLocalWork: true });

	return { archive, done, clearSettled, stopTree, clones, cleanUp, discardRetired };
};
