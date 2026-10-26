import { messageOf } from "./lib/errors";
import { groupBy } from "./lib/group-by";
import { BECAUSE, holderName, leaseOf, reconcileLeases, withDelegated, withHolder, withPending, writeOf, type Actor, type FeedEntry, type Holder, type LeaseBook, type LeasePr, type LeaseVerb, type PushRecord, type SessionHolder, type Told } from "./lib/pr-leases";
import type { Io } from "./lanes";

export type LeaseSessions = { alive: SessionHolder[]; onBranches: { session: SessionHolder; branch: string }[] };
export type LeaseIo = {
	station: string;
	book: () => Promise<LeaseBook>;
	mutate: <T>(change: (book: LeaseBook) => { book: LeaseBook; result: T }) => Promise<T>;
	feed: (project: string, entries: readonly FeedEntry[]) => Promise<void>;
	feedOf: (project: string) => Promise<FeedEntry[]>;
	sessions: () => Promise<LeaseSessions>;
	pushes: () => Promise<PushRecord[]>;
	tell: (told: Told) => Promise<void>;
};

export class LeaseHeld extends Error {
	constructor(readonly pr: number, readonly holder: Holder) {
		super(`#${pr}'s lease is with ${holderName(holder)}, so Pull Requests asked it rather than writing.`);
	}
}

const iso = (ms: number) => new Date(ms).toISOString();
const clockOf = (at: string) => at.slice(11, 16);

const DID: Readonly<Record<"draft" | "ready" | "auto-merge", (pr: number) => string>> = {
	draft: (pr) => `converted #${pr} to draft`,
	ready: (pr) => `marked #${pr} ready for review`,
	"auto-merge": (pr) => `switched auto-merge on #${pr}`,
};
const WOULD: Readonly<Record<LeaseVerb, string>> = {
	rebase: "rebase it onto its base",
	squash: "squash it to one commit",
	draft: "convert it to draft",
	ready: "mark it ready for review",
	"auto-merge": "switch its auto-merge",
	merge: "merge it",
};

const askWords = (pr: number, verb: LeaseVerb) =>
	`Pull Requests would ${WOULD[verb]} (#${pr}), but you hold #${pr}'s lease, so it wrote nothing. Do it yourself, or let Pull Requests do it with actions.prs.delegateLease({ pr: ${pr}, verbs: ["${verb}"] }).`;

type Moved = { kind: string };
const STATION: Actor = { kind: "station" };

export const leaseGuarded = (io: Io): { io: Io; acting: <T>(actor: Actor, pr: number, run: () => Promise<T>) => Promise<T> } => {
	const { leases } = io;
	const station: Holder = { kind: "station", id: leases.station };
	const permits = new Map<number, Actor>();
	const byOf = (actor: Actor) => (actor.kind === "station" ? leases.station : actor.kind === "brian" ? "brian" : actor.id);
	const admitted = async (pr: number, verb: LeaseVerb) => {
		const at = iso(io.now());
		const actor = permits.get(pr) ?? STATION;
		const decision = await leases.mutate((book) => {
			const decided = writeOf(book, pr, verb, leases.station, actor);
			return { book: decided.kind === "take" ? withHolder(book, pr, station, at) : book, result: { decided, lease: leaseOf(book, pr) } };
		});
		const { decided, lease } = decision;
		if (decided.kind === "ask") {
			const { holder } = decided;
			if (holder.kind === "session") await leases.tell({ to: holder.id, requestId: `lease-ask-${pr}-${verb}-${lease!.head}`, body: askWords(pr, verb) }).catch((error: unknown) => console.warn(`[prs] could not ask #${pr}'s holder: ${messageOf(error)}`));
			throw new LeaseHeld(pr, holder);
		}
		return { at, lease, by: byOf(actor), tell: decided.kind === "write" ? decided.tell : null };
	};
	const movingHead = async <T extends Moved>(pr: number, verb: "rebase" | "squash", write: () => Promise<T>): Promise<T> => {
		const { at, lease, by, tell } = await admitted(pr, verb);
		if (lease === null) return write();
		await leases.mutate((book) => ({ book: withPending(book, pr, { by, what: verb, tell: tell?.holder.id ?? null, because: tell?.because ?? "delegated", at }), result: undefined }));
		const cleared = () => leases.mutate((book) => ({ book: withPending(book, pr, null), result: undefined }));
		let result: T;
		try { result = await write(); }
		catch (error) { await cleared(); throw error; }
		if (result.kind === "conflict") await cleared();
		return result;
	};
	const keepingHead = async (pr: number, verb: "draft" | "ready" | "auto-merge", what: string, write: () => Promise<void>): Promise<void> => {
		const { at, lease, by, tell } = await admitted(pr, verb);
		await write();
		if (lease === null) return;
		await leases.feed(lease.project, [{ pr, at, by, what, fromHead: lease.head, toHead: lease.head, newWork: false }]);
		if (tell !== null) await leases.tell({ to: tell.holder.id, requestId: `lease-wrote-${pr}-${what}-${at}`, body: `Pull Requests ${DID[verb](pr)} at ${clockOf(at)}, ${BECAUSE[tell.because]}.` });
	};
	const { setDraft } = io.github;
	const acting = async <T,>(actor: Actor, pr: number, run: () => Promise<T>): Promise<T> => {
		permits.set(pr, actor);
		try { return await run(); }
		finally { permits.delete(pr); }
	};
	const guarded: Io = {
		...io,
		github: {
			...io.github,
			updateBranch: (pr) => movingHead(pr, "rebase", () => io.github.updateBranch(pr)),
			autoMerge: (pr, on, method) => keepingHead(pr, "auto-merge", on ? "auto-merge on" : "auto-merge off", () => io.github.autoMerge(pr, on, method)),
			...(setDraft === undefined ? {} : { setDraft: (pr: number, draft: boolean) => keepingHead(pr, draft ? "draft" : "ready", draft ? "draft" : "ready", () => setDraft(pr, draft)) }),
		},
		git: { ...io.git, squash: (pr, target) => movingHead(pr, "squash", () => io.git.squash(pr, target)) },
	};
	return { io: guarded, acting };
};

export type LeasedPr = LeasePr & { handedTo: string | null };

export const reconcileOn = async (io: Io, prs: readonly LeasedPr[]): Promise<LeaseBook> => {
	const { leases } = io;
	const [sessions, pushes] = await Promise.all([leases.sessions(), leases.pushes()]);
	const now = iso(io.now());
	const { book, fed, told } = await leases.mutate((current) => {
		const reconciled = reconcileLeases({
			now, station: leases.station, prs, pushes, book: current,
			alive: sessions.alive, onBranches: sessions.onBranches,
			handed: prs.flatMap((pr) => (pr.handedTo === null ? [] : [{ pr: pr.number, sessionId: pr.handedTo }])),
		});
		return { book: reconciled.book, result: reconciled };
	});
	const projectOf = new Map(prs.map((pr) => [pr.number, pr.project]));
	for (const [project, entries] of groupBy(fed, (entry) => projectOf.get(entry.pr)!)) await leases.feed(project, entries);
	for (const each of told) await leases.tell(each).catch((error: unknown) => console.warn(`[prs] could not tell ${each.to}: ${messageOf(error)}`));
	return book;
};

const isHeldBy = (holder: Holder | null, sessionId: string) => holder?.kind === "session" && holder.id === sessionId;

export const leaseActions = (io: Io, isDraftOf: (pr: number) => boolean) => {
	const { leases } = io;
	const at = () => iso(io.now());
	const holderOnly = (book: LeaseBook, pr: number, sessionId: string) => {
		const lease = leaseOf(book, pr);
		if (lease === null) throw new Error(`#${pr} has no lease: Pull Requests leases only your open pull requests.`);
		if (!isHeldBy(lease.holder, sessionId)) throw new Error(`Only #${pr}'s lease holder does this, and that is ${lease.holder === null ? "no one" : holderName(lease.holder)}.`);
		return lease;
	};
	return {
		delegate: (pr: number, sessionId: string, verbs: readonly LeaseVerb[]) => leases.mutate((book) => {
			holderOnly(book, pr, sessionId);
			return { book: withDelegated(book, pr, verbs), result: { pr, delegated: [...verbs] } };
		}),
		release: (pr: number, sessionId: string) => leases.mutate((book) => {
			holderOnly(book, pr, sessionId);
			const next: Holder | null = isDraftOf(pr) ? null : { kind: "station", id: leases.station };
			return { book: withHolder(book, pr, next, at()), result: { pr, holder: next === null ? "no one" : holderName(next) } };
		}),
		ask: async (pr: number, asker: SessionHolder, why: string) => {
			type Asked = { pr: number; state: "granted" | "yours" | "held"; holder: Holder | null };
			const answer = await leases.mutate((book): { book: LeaseBook; result: Asked } => {
				const lease = leaseOf(book, pr);
				if (lease === null) throw new Error(`#${pr} has no lease: Pull Requests leases only your open pull requests.`);
				if (lease.holder === null) return { book: withHolder(book, pr, asker, at()), result: { pr, state: "granted", holder: null } };
				if (isHeldBy(lease.holder, asker.id)) return { book, result: { pr, state: "yours", holder: null } };
				return { book, result: { pr, state: "held", holder: lease.holder } };
			});
			if (answer.holder?.kind === "session") await leases.tell({ to: answer.holder.id, requestId: `lease-asked-${pr}-${asker.id}`, body: `${asker.name} asks for #${pr}'s lease: ${why} If you are done with #${pr}, let it go with actions.prs.releaseLease({ pr: ${pr} }).` });
			return { pr, state: answer.state, ...(answer.holder === null ? {} : { holder: holderName(answer.holder) }) };
		},
		read: async (pr: number | null) => {
			const book = await leases.book();
			const shown = book.leases.filter((lease) => pr === null || lease.pr === pr);
			const projects = [...new Set(shown.map((lease) => lease.project))];
			const fed = (await Promise.all(projects.map((project) => leases.feedOf(project)))).flat().filter((entry) => shown.some((lease) => lease.pr === entry.pr));
			return {
				leases: shown.map((lease) => ({ pr: lease.pr, branch: lease.branch, project: lease.project, holder: lease.holder === null ? null : holderName(lease.holder), since: lease.since, delegated: lease.delegated, gates: lease.gates })),
				writes: fed.slice(-READ_WRITES),
			};
		},
	};
};
const READ_WRITES = 50;
