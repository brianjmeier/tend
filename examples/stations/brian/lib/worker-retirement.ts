import { omit } from "./decode";
import { messageOf } from "./errors";
import type { Descendant, DescendantEnd } from "./supervised-descendants";
import { grouped, projectWorkers, type WorkerSummary, type WorkersProjection } from "./worker-projection";
import type { WorkerRecovery } from "./worker-recovery";
import type { WorkerOrigin, WorkerRole, WorkerRoster } from "./worker-roster";
import type { WorkerStation, WorkerTend } from "./worker-tend";

export const BACKGROUND_DONE_REFUSAL =
	'A background Worker reports to its supervisor with sessions.send { delivery: "queue" }, not done; done is the frontline Worker\'s word to the person.';

type ArchiveName = { workerId?: string; sessionId?: string; slot?: string };
type ArchiveReach = "worker" | "tree";
type ArchiveRequest = (ArchiveName | { by: "workerId" | "sessionId" | "slot"; id: string }) & { reach: ArchiveReach };
type ArchiveAccepted = { slot: string; sessionId: string | null; role: WorkerRole; reach: ArchiveReach };
type ArchiveRefused = { workerId: string; reason: string };

const descendantOf = (worker: Pick<WorkerSummary, "slot" | "sessionId">): Descendant =>
	worker.sessionId === null ? { kind: "pending", slot: worker.slot } : { kind: "landed", slot: worker.slot, sessionId: worker.sessionId };

const archiveNameFrom = (input: ArchiveRequest): ArchiveName => {
	if ("by" in input) return { [input.by]: input.id };
	return input;
};

const workerKeyOf = (input: ArchiveRequest): string => "id" in input ? input.id : input.workerId ?? input.sessionId ?? input.slot ?? "unknown";

export const createWorkerRetirement = ({
	roster,
	now,
	end,
	projectionFor,
	recovery: { ownedWorker },
}: {
	roster: WorkerRoster;
	now: () => string;
	end(tend: WorkerTend, child: Descendant, how: DescendantEnd): Promise<void>;
	projectionFor(tend: WorkerTend, ctx: WorkerStation, standing: WorkersProjection | undefined): Promise<WorkersProjection>;
	recovery: Pick<WorkerRecovery, "ownedWorker">;
}) => {
	const archiveNameOf = async (
		ctx: WorkerStation,
		input: ArchiveName,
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

	const workerNamed = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: ArchiveName,
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
		standing?: WorkersProjection,
	): Promise<WorkerSummary> => {
		const named = await archiveNameOf(ctx, input, requestedBy);
		const projection = await projectionFor(tend, ctx, standing);
		const worker = projection.workers.find(
			(candidate) =>
				grouped(candidate.state) &&
				(named.sessionId === undefined
					? candidate.slot === named.slot
					: candidate.sessionId === named.sessionId),
		);
		if (worker === undefined) throw new Error("That session is not a Worker this station can archive.");
		return worker;
	};

	const refuseIfNotAllowed = (
		worker: WorkerSummary,
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
		named: ArchiveName,
	): void => {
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
	};

	const archive = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: ArchiveName,
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
		standing?: WorkersProjection,
	): Promise<{ slot: string; sessionId: string | null; role: WorkerRole }> => {
		const worker = await workerNamed(tend, ctx, input, requestedBy, standing);
		refuseIfNotAllowed(worker, requestedBy, input);
		await end(tend, descendantOf(worker), "archive");
		return { slot: worker.slot, sessionId: worker.sessionId, role: worker.role };
	};

	const descendantsIn = (workers: readonly WorkerSummary[], root: WorkerSummary): WorkerSummary[] => {
		if (root.slot === root.root) return workers.filter((worker) => grouped(worker.state) && worker.root === root.root);
		const bySupervisor = new Map<string, WorkerSummary[]>();
		for (const worker of workers) {
			if (worker.supervisor === null || !grouped(worker.state)) continue;
			bySupervisor.set(worker.supervisor, [...(bySupervisor.get(worker.supervisor) ?? []), worker]);
		}
		const found: WorkerSummary[] = [];
		const seen = new Set<string>();
		const walk = (worker: WorkerSummary): void => {
			if (seen.has(worker.slot)) return;
			seen.add(worker.slot);
			found.push(worker);
			if (worker.sessionId === null) return;
			for (const child of bySupervisor.get(worker.sessionId) ?? []) walk(child);
		};
		walk(root);
		return found;
	};

	const archiveTargets = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: ArchiveRequest,
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
		standing?: WorkersProjection,
	): Promise<WorkerSummary[]> => {
		const named = archiveNameFrom(input);
		const projection = await projectionFor(tend, ctx, standing);
		const root = await workerNamed(tend, ctx, named, requestedBy, projection);
		return input.reach === "tree" ? descendantsIn(projection.workers, root) : [root];
	};

	const archiveNameFor = (worker: WorkerSummary): ArchiveName =>
		worker.sessionId === null ? { slot: worker.slot } : { sessionId: worker.sessionId };

	let draining: Promise<void> | null = null;
	const drainLeaving = async (tend: WorkerTend, ctx: WorkerStation): Promise<void> => {
		if (draining !== null) return draining;
		draining = (async () => {
			const failed = new Set<string>();
			while (true) {
				const projection = projectWorkers(await roster.entries(), ctx.sessions);
				const next = projection.workers
					.filter((worker) => worker.state === "leaving" && !failed.has(worker.slot))
					.sort((left, right) => right.depth - left.depth || left.slot.localeCompare(right.slot))[0];
				if (next === undefined) return;
				try {
					await end(tend, descendantOf(next), "archive");
				} catch (error) {
					failed.add(next.slot);
					const at = now();
					const message = messageOf(error);
					await roster.patch(next.slot, (entry) =>
						entry.leaving === undefined ? entry : { ...entry, leavingFailure: { at, message } },
					);
				}
			}
		})().finally(() => { draining = null; });
		return draining;
	};

	const archiveMany = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: ({ workers: readonly ArchiveRequest[] } | ArchiveRequest),
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
		standing?: WorkersProjection,
	): Promise<{ accepted: ArchiveAccepted[]; refused: ArchiveRefused[] }> => {
		const accepted = new Map<string, ArchiveAccepted>();
		const refused: ArchiveRefused[] = [];
		const requests = ("workers" in input ? input.workers : [input]).map((request) => ({ ...request, reach: request.reach ?? "worker" as const }));
		for (const request of requests) {
			let targets: WorkerSummary[];
			try {
				targets = await archiveTargets(tend, ctx, request, requestedBy, standing);
			} catch (error) {
				refused.push({ workerId: workerKeyOf(request), reason: messageOf(error) });
				continue;
			}
			for (const target of targets) {
				try {
					refuseIfNotAllowed(target, requestedBy, archiveNameFor(target));
					accepted.set(target.slot, { slot: target.slot, sessionId: target.sessionId, role: target.role, reach: request.reach });
				} catch (error) {
					refused.push({ workerId: target.slot, reason: messageOf(error) });
				}
			}
		}
		const marked = [...accepted.values()];
		if (marked.length > 0) {
			const at = now();
			const bySlot = new Map(marked.map((worker) => [worker.slot, worker]));
			await roster.mutate((entries) => ({
				entries: entries.map((entry) => {
					const worker = bySlot.get(entry.slot);
					return worker === undefined || entry.archived === true ? entry : { ...entry, leaving: { at, reach: worker.reach, by: requestedBy } };
				}),
				result: undefined,
			}));
			void Promise.resolve(tend.manage(() => ({ result: drainLeaving(tend, ctx), teardown: () => {} }))).catch(() => undefined);
		}
		return { accepted: marked, refused };
	};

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
		const inputRevision = ctx.sessions.find((session) => session.id === requestedBy.sessionId)?.inputRevision ?? null;
		await roster.patch(entry.slot, (current) => ({ ...current, done: { at: now(), summary, pr, inputRevision } }));
		return {
			recorded: true,
			pr,
			message: pr === null
				? "Recorded. End your turn and wait: the person decides what comes next."
				: `Recorded. End your turn and wait: the person decides whether this session babysits PR #${pr}, carries on, or is archived.`,
		};
	};

	const closeDone = async (ctx: WorkerStation, input: { sessionId: string }): Promise<{ closed: true }> => {
		const entry = (await roster.entries()).find((candidate) => candidate.sessionId === input.sessionId && candidate.archived !== true);
		if (entry === undefined || !ctx.sessions.some((session) => session.id === input.sessionId)) throw new Error("That session is not a Worker of this station.");
		await roster.patch(entry.slot, ({ done: _, ...current }) => current);
		return { closed: true };
	};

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
		const pending = tree.filter((worker) => worker.role === "background" && worker.state === "pending");
		const targets = tree
			.filter((worker) => worker.role === "background" && worker.sessionId !== null)
			.sort((left, right) => right.depth - left.depth);
		const stopped: string[] = [];
		const failures: Array<{ slot: string; message: string }> = [];
		for (const worker of [...pending, ...targets]) {
			try {
				await end(tend, descendantOf(worker), "archive");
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
	return { archive, archiveMany, drainLeaving, done, closeDone, clearSettled, stopTree };
};
