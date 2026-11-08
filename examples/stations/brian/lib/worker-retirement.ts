import { omit } from "./decode";
import { messageOf } from "./errors";
import { groupBy } from "./group-by";
import type { Descendant, DescendantEnd } from "./supervised-descendants";
import { grouped, projectWorkers, type WorkerSummary, type WorkersProjection } from "./worker-projection";
import { supervisesThrough } from "./worker-ancestry";
import type { KeptRecheck } from "./worker-lifecycle";
import type { WorkerRecovery } from "./worker-recovery";
import type { RosterEntry, WorkerOrigin, WorkerRole, WorkerRoster } from "./worker-roster";
import type { WorkerStation, WorkerTend } from "./worker-tend";

export const BACKGROUND_DONE_REFUSAL =
	'A background Worker reports to its supervisor with sessions.send { delivery: "steer", when: "now", requestId }, not done; done is the frontline Worker\'s word to the person.';

type ArchiveName = { workerId?: string; sessionId?: string; slot?: string };
type ArchiveReach = "worker" | "tree";
type ArchiveRequest = { by: "workerId" | "sessionId" | "slot"; id: string; reach: ArchiveReach; skipRunning: boolean };
type ArchiveAccepted = { slot: string; sessionId: string | null; role: WorkerRole; reach: ArchiveReach };
type ArchiveRefused = { workerId: string; reason: string };
type ArchiveSkipped = { workerId: string; reason: "running" };
type AlreadyArchived = { slot: string; sessionId: string | null; at: string | null; cloneKeptBecause: string | null; cloneReclaimed: boolean; freedBytes: number };
type Retired = Pick<RosterEntry, "slot" | "archivedAt" | "cloneRetention"> & { sessionId?: string | null };
type Leaving = NonNullable<RosterEntry["leaving"]>;

const descendantOf = (worker: Pick<WorkerSummary, "slot" | "sessionId">): Descendant =>
	worker.sessionId === null ? { kind: "pending", slot: worker.slot } : { kind: "landed", slot: worker.slot, sessionId: worker.sessionId };

const leavingEndOf = (entries: readonly RosterEntry[], slot: string): Leaving["end"] => {
	const leaving = entries.find((entry) => entry.slot === slot)?.leaving;
	if (leaving === undefined) throw new Error(`Worker ${slot} is not leaving.`);
	return leaving.end;
};

const isArchivedWorker = (worker: WorkerSummary): boolean => worker.retirement?.kind === "archived";

const alreadyArchivedOf = ({ slot, sessionId, archivedAt, cloneRetention }: Retired): AlreadyArchived => ({
	slot,
	sessionId: sessionId ?? null,
	at: archivedAt ?? cloneRetention?.at ?? null,
	cloneKeptBecause: cloneRetention?.reason ?? null,
	cloneReclaimed: false,
	freedBytes: 0,
});

const rechecked = (worker: AlreadyArchived, recheck: KeptRecheck | undefined): AlreadyArchived => {
	if (recheck === undefined) return worker;
	if (recheck.reclaimed) return { ...worker, cloneKeptBecause: null, cloneReclaimed: true };
	return { ...worker, cloneKeptBecause: recheck.keptBecause, freedBytes: recheck.freedBytes };
};

const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`;

const allArchivedWords = (already: readonly AlreadyArchived[]): string => {
	const kept = already.filter((worker) => worker.cloneKeptBecause !== null).length;
	const reclaimed = already.filter((worker) => worker.cloneReclaimed).length;
	const freed = already.reduce((sum, worker) => sum + worker.freedBytes, 0);
	const head = already.length === 1 ? "It was already archived" : `All ${already.length} were already archived`;
	const said = [reclaimed === 0 && freed === 0 ? `${head}, so nothing changed.` : `${head}.`];
	if (reclaimed > 0) said.push(already.length === 1 ? "Its clone's work is on origin now, so the clone is removed." : `${reclaimed} ${reclaimed === 1 ? "clone's work is" : "clones' work is"} on origin now, so ${reclaimed === 1 ? "that clone is" : "those clones are"} removed.`);
	if (freed > 0) said.push(`Dependencies and build output removed from kept clones freed ${megabytes(freed)}.`);
	if (kept > 0) said.push(already.length === 1 ? "Its clone is kept: read keptClones." : `${kept} ${kept === 1 ? "keeps its clone" : "keep their clones"}: read keptClones.`);
	return said.join(" ");
};

const notInTree = (worker: WorkerSummary): string =>
	worker.supervisor === null
		? `Worker ${worker.slot} is not in your tree: no session started it, so only the person or the Lead Worker archives it.`
		: `Worker ${worker.slot} is not in your tree: session ${worker.supervisor} started it, so ask it to archive Worker ${worker.slot}.`;

const archiveNameFrom = (input: ArchiveRequest): ArchiveName => ({ [input.by]: input.id });

export const createWorkerRetirement = ({
	roster,
	now,
	end,
	releaseLeases,
	recheckKept,
	projectionFor,
	recovery: { controllableWorker },
}: {
	roster: WorkerRoster;
	now: () => string;
	end(tend: WorkerTend, child: Descendant, how: DescendantEnd): Promise<void>;
	releaseLeases(tend: WorkerTend, sessionId: string): Promise<void>;
	recheckKept(tend: WorkerTend, slot: string): Promise<KeptRecheck | undefined>;
	projectionFor(tend: WorkerTend, ctx: WorkerStation, standing: WorkersProjection | undefined): Promise<WorkersProjection>;
	recovery: Pick<WorkerRecovery, "controllableWorker">;
}) => {
	const archiveNameOf = async (
		tend: WorkerTend,
		input: ArchiveName,
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	): Promise<{ sessionId?: string; slot?: string }> => {
		if (input.workerId !== undefined) {
			if (input.slot !== undefined || input.sessionId !== undefined)
				throw new Error("Name one workerId, session id, or slot.");
			const entry = await controllableWorker(tend, input.workerId, requestedBy);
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
		const named = await archiveNameOf(tend, input, requestedBy);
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
		workers: readonly WorkerSummary[],
		worker: WorkerSummary,
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
		named: ArchiveName,
	): void => {
		if (requestedBy.kind === "session" && named.sessionId === undefined && !(worker.state === "failed" && worker.sessionId === null)) {
			throw new Error("A Worker supervisor must name its child's session id unless the launch failed before creating a session.");
		}
		if (
			requestedBy.kind === "session" &&
			(worker.role !== "background" || !supervisesThrough(workers, worker, requestedBy.sessionId))
		) {
			throw new Error(notInTree(worker));
		}
		if (requestedBy.kind === "session" && worker.state !== "returned" && !(worker.state === "failed" && worker.sessionId === null)) {
			throw new Error(
				`A Worker supervisor can archive its child only after it has returned; this Worker is ${worker.state}.`,
			);
		}
	};

	const descendantsIn = (workers: readonly WorkerSummary[], root: WorkerSummary): WorkerSummary[] => {
		if (root.slot === root.root) return workers.filter((worker) => grouped(worker.state) && worker.root === root.root);
		const bySupervisor = groupBy(workers.filter((worker) => grouped(worker.state)), (worker) => worker.supervisor);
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
		projection: WorkersProjection,
	): Promise<WorkerSummary[]> => {
		const root = await workerNamed(tend, ctx, archiveNameFrom(input), requestedBy, projection);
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
				const entries = await roster.entries();
				const projection = projectWorkers(entries, ctx.sessions);
				const next = projection.workers
					.filter((worker) => worker.state === "leaving" && !failed.has(worker.slot))
					.sort((left, right) => right.depth - left.depth || left.slot.localeCompare(right.slot))[0];
				if (next === undefined) return;
				try {
					await end(tend, descendantOf(next), leavingEndOf(entries, next.slot));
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

	const startDraining = (tend: WorkerTend, ctx: WorkerStation): void => {
		if (draining !== null) return;
		void Promise.resolve(tend.manage(() => ({ result: drainLeaving(tend, ctx), teardown: () => {} }))).catch(() => undefined);
	};

	const archiveMany = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: { workers: readonly ArchiveRequest[] },
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
		standing?: WorkersProjection,
	): Promise<{ accepted: ArchiveAccepted[]; refused: ArchiveRefused[]; skipped: ArchiveSkipped[]; alreadyArchived: AlreadyArchived[]; said: string | null }> => {
		const accepted = new Map<string, ArchiveAccepted>();
		const refused: ArchiveRefused[] = [];
		const skipped: ArchiveSkipped[] = [];
		const already = new Map<string, AlreadyArchived>();
		const projection = await projectionFor(tend, ctx, standing);
		const isNamedBy = (request: ArchiveRequest) => (worker: WorkerSummary): boolean =>
			request.by === "sessionId" ? worker.sessionId === request.id : worker.slot === request.id;
		const belowArchived = (request: ArchiveRequest, worker: WorkerSummary): WorkerSummary[] => {
			if (requestedBy.kind === "session" && !supervisesThrough(projection.workers, worker, requestedBy.sessionId)) {
				refused.push({ workerId: worker.slot, reason: notInTree(worker) });
				return [];
			}
			already.set(worker.slot, alreadyArchivedOf(worker));
			return request.reach === "tree" ? descendantsIn(projection.workers, worker).filter((below) => below.slot !== worker.slot) : [];
		};
		const namedInArchive = async (request: ArchiveRequest): Promise<boolean> => {
			if (requestedBy.kind === "session" || projection.workers.some(isNamedBy(request))) return false;
			const archived = await roster.archivedOf(request.id);
			if (archived === undefined) return false;
			already.set(archived.slot, alreadyArchivedOf(archived));
			return true;
		};
		const targetsOf = async (request: ArchiveRequest): Promise<WorkerSummary[]> => {
			try {
				return await archiveTargets(tend, ctx, request, requestedBy, projection);
			} catch (error) {
				refused.push({ workerId: request.id, reason: messageOf(error) });
				return [];
			}
		};
		for (const request of input.workers) {
			if (await namedInArchive(request)) continue;
			const archived = projection.workers.find((worker) => isArchivedWorker(worker) && isNamedBy(request)(worker));
			for (const target of archived === undefined ? await targetsOf(request) : belowArchived(request, archived)) {
				if (isArchivedWorker(target)) {
					already.set(target.slot, alreadyArchivedOf(target));
					continue;
				}
				if (request.skipRunning && descendantsIn(projection.workers, target).some((worker) => worker.state === "running")) {
					skipped.push({ workerId: target.slot, reason: "running" });
					continue;
				}
				try {
					refuseIfNotAllowed(projection.workers, target, requestedBy, archiveNameFor(target));
					accepted.set(target.slot, { slot: target.slot, sessionId: target.sessionId, role: target.role, reach: request.reach });
				} catch (error) {
					refused.push({ workerId: target.slot, reason: messageOf(error) });
				}
			}
		}
		const marked = [...accepted.values()];
		for (const worker of marked) if (worker.sessionId !== null) await releaseLeases(tend, worker.sessionId);
		await leave(tend, ctx, new Map(marked.map((worker) => [worker.slot, { reach: worker.reach, end: "archive", by: requestedBy }])));
		const mayRecheck = (slot: string): boolean => {
			if (requestedBy.kind === "user") return true;
			const worker = projection.workers.find((candidate) => candidate.slot === slot);
			return worker !== undefined && supervisesThrough(projection.workers, worker, requestedBy.sessionId);
		};
		const alreadyArchived: AlreadyArchived[] = [];
		for (const worker of already.values()) {
			alreadyArchived.push(worker.cloneKeptBecause !== null && mayRecheck(worker.slot) ? rechecked(worker, await recheckKept(tend, worker.slot)) : worker);
		}
		const isAllArchived = alreadyArchived.length > 0 && marked.length === 0 && refused.length === 0 && skipped.length === 0;
		return { accepted: marked, refused, skipped, alreadyArchived, said: isAllArchived ? allArchivedWords(alreadyArchived) : null };
	};

	const leave = async (tend: WorkerTend, ctx: WorkerStation, marks: ReadonlyMap<string, Omit<Leaving, "at">>): Promise<void> => {
		if (marks.size === 0) return;
		const at = now();
		await roster.mutate((entries) => ({
			entries: entries.map((entry) => {
				const mark = marks.get(entry.slot);
				return mark === undefined || entry.archived === true ? entry : { ...entry, leaving: { at, ...mark } };
			}),
			result: undefined,
		}));
		startDraining(tend, ctx);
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
		leaving: string[];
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
		const skipped: Array<{ workerId: string; reason: string }> = [];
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
		const settled = own.filter((child) => isSettledTree(child)).map((worker): ArchiveRequest =>
			worker.sessionId === null ? { by: "slot", id: worker.slot, reach: "worker", skipRunning: false } : { by: "sessionId", id: worker.sessionId, reach: "worker", skipRunning: false });
		const answered = await archiveMany(tend, ctx, { workers: settled }, requestedBy, projection);
		return {
			leaving: answered.accepted.map((worker) => worker.slot),
			skipped,
			failures: answered.refused.map((refusal) => ({ workerId: refusal.workerId, message: refusal.reason })),
		};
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
	return { archiveMany, leave, drainLeaving, startDraining, done, closeDone, clearSettled, stopTree };
};
