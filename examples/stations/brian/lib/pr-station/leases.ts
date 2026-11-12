import type { ActionCaller } from "tend";

import { messageOf } from "../errors";
import { isLeadSession } from "../lead-ref";
import { isStationLeadCaller } from "../station-leads";
import { requestIdFrom } from "../request-id";
import { groupBy } from "../group-by";
import { BLOCKED_LABEL, blockersOf, blockerWords, gateFixesOf, gateKey, gatePatternRefusal, gateRefusal, gateReplaceRefusal, gateWords, isBlocker, liftedOf, openGateFor, untilWords, withGate, withoutGate, type Blocker } from "../pr-gates";
import { BECAUSE, FREE_WORDS, heldWaitsWords, holderName, holdWords, declinedOf, isGranted, isHeldForStation, leaseOf, leaseStatesOf, reconcileLeases, withDeclined, withDelegated, withHold, withHolder, withPending, withReleased, writeOf, type Actor, type FeedEntry, type Gate, type GateUntil, type Declined, type Hold, type Holder, type HolderLives, type Lease, type LeaseBook, type LeasePr, type LeaseVerb, type PushRecord, type SessionHolder, type Told, type Cause, type WaitsOn } from "../pr-leases";
import { askOf, asksOn, type AskAnswer, contestWords, firstAskOf, grantedWords, isSettledFor, keeperOf, SETTLED_NOTE, settledOf, settledWords, withAsk, withKeeper, withoutAsks, withoutAsksBy, type Decision, type KeeperBook, type LeaseAsk, type Settled } from "../pr-keeper";
import type { Io } from "./lanes";
import type { LeaseCandidate } from "./lease-targets";
import { reviewBotLoginOf } from "./facts";
import { ownerPushesOf, pushMailsOf, type PrWorker } from "./push-notice";
import { Refusal } from "../refusal";
import { isHeldDraft, rulesRefusalOf } from "../merge-rules";

export type LeaseSessions = HolderLives & { candidates: readonly LeaseCandidate[]; workers: readonly PrWorker[] };
export type LeaseIo = {
	station: string;
	book: () => Promise<LeaseBook>;
	mutate: <T>(change: (book: LeaseBook) => { book: LeaseBook; result: T }) => Promise<T>;
	settle: <T>(change: (book: LeaseBook, keepers: KeeperBook) => { book: LeaseBook; keepers: KeeperBook; result: T }) => Promise<T>;
	keepers: () => Promise<KeeperBook>;
	wakeKeeper: (project: string, body: string, requestId: string, standing: string | null) => Promise<string>;
	feed: (project: string, entries: readonly FeedEntry[]) => Promise<void>;
	feedOf: (project: string) => Promise<FeedEntry[]>;
	sessions: (heads: readonly BranchHead[]) => Promise<LeaseSessions>;
	pushes: () => Promise<PushRecord[]>;
	tell: (told: Told) => Promise<void>;
	actingAs: <T>(actor: Actor, run: () => Promise<T>) => Promise<T>;
	actor: () => Actor | null;
	/** Runs a write on behalf of the session and reason that caused it, so the feed names them. */
	causedBy: <T>(cause: Cause, run: () => Promise<T>) => Promise<T>;
	cause: () => Cause | null;
	filed: (pattern: string) => Promise<boolean>;
	/** Whether the decision or ask a blocker waits on has its answer. */
	answered: (waitsOn: WaitsOn) => boolean;
};

export type BranchHead = { branch: string; head: string };

export class LeaseRefusal extends Refusal {}
export class LeaseHeld extends LeaseRefusal {
	constructor(readonly pr: number, readonly holder: Holder, station: string) {
		super(`#${pr}'s lease is with ${holderName(holder)}, so the ${station} station asked it rather than writing.`);
	}
}
export const declinedWords = (pr: number, holder: Holder, declined: Declined): string =>
	`${holderName(holder)} holds #${pr}'s lease and declined to let the station ${WOULD[declined.verb]} at this head: ${declined.why}`;
export class LeaseDeclined extends LeaseRefusal {
	constructor(readonly pr: number, readonly holder: Holder, readonly declined: Declined) {
		super(declinedWords(pr, holder, declined));
	}
}
export class GateClosed extends LeaseRefusal {
	constructor(readonly pr: number, readonly gate: Gate) {
		super(gateRefusal(pr, gate));
	}
}

export class RulesUnmet extends LeaseRefusal {}
export const rulesHoldOf = (book: LeaseBook, pr: number, verb: "ready" | "auto-merge" | "merge", head: string | null): string | null => {
	const lease = leaseOf(book, pr);
	if (lease === null || (verb === "ready" && !isHeldDraft(lease.rules))) return null;
	return rulesRefusalOf(pr, lease.rules, head ?? lease.head);
};

const iso = (ms: number) => new Date(ms).toISOString();
const BRIAN = "brian";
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

const askWords = (pr: number, verb: LeaseVerb, station: string) =>
	`The ${station} station would ${WOULD[verb]} (#${pr}), but you hold #${pr}'s lease, so it wrote nothing. Do it yourself, let the ${station} station do it with actions.${station}.delegateLease({ pr: ${pr}, verbs: ["${verb}"] }), or decline with actions.${station}.declineLease({ pr: ${pr}, verb: "${verb}", why }).`;

type Moved = { kind: string };
const STATION: Actor = { kind: "station" };
const ACTOR_REASON: Readonly<Record<Actor["kind"], string>> = { station: "the station's own pass", brian: "Brian's press", session: "the session's own call" };
export const causeOfActor = (actor: Actor, what: string): Cause => ({ session: actor.kind === "session" ? actor.id : null, reason: `${what}: ${ACTOR_REASON[actor.kind]}` });

export const leaseGuarded = (io: Io): Io => {
	const { leases } = io;
	const station: Holder = { kind: "station", id: leases.station };
	const byOf = (actor: Actor) => (actor.kind === "station" ? leases.station : actor.kind === "brian" ? "brian" : actor.id);
	const admitted = async (pr: number, verb: LeaseVerb) => {
		const at = iso(io.now());
		const actor = leases.actor() ?? STATION;
		const decision = await leases.mutate((book) => {
			const decided = writeOf(book, pr, verb, leases.station, actor);
			return { book: decided.kind === "take" ? withHolder(book, pr, station, at) : book, result: { decided, lease: leaseOf(book, pr) } };
		});
		const { decided, lease } = decision;
		if (decided.kind === "ask") {
			const { holder } = decided;
			const declined = declinedOf(lease, verb);
			if (declined !== null) throw new LeaseDeclined(pr, holder, declined);
			if (holder.kind === "session") await leases.tell({ to: holder.id, requestId: requestIdFrom("lease-ask", pr, verb, lease!.head), body: askWords(pr, verb, leases.station) }).catch((error: unknown) => console.warn(`[${leases.station}] could not ask #${pr}'s holder: ${messageOf(error)}`));
			throw new LeaseHeld(pr, holder, leases.station);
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
	const keepingHead = async (pr: number, verb: "draft" | "ready" | "auto-merge", what: string, opens: boolean, write: () => Promise<void>): Promise<void> => {
		const book = opens ? await leases.book() : null;
		const gate = book === null ? null : openGateFor(book, pr, (leases.actor() ?? STATION).kind === "brian");
		if (gate !== null) throw new GateClosed(pr, gate);
		const isRuled = book !== null && verb !== "draft" && (leaseOf(book, pr)?.rules.rules.length ?? 0) > 0;
		const held = isRuled ? rulesHoldOf(book, pr, verb, (await io.github.head(pr)).head) : null;
		if (held !== null) throw new RulesUnmet(held);
		const { at, lease, by, tell } = await admitted(pr, verb);
		await write();
		if (lease === null) return;
		await leases.feed(lease.project, [{ pr, at, by, what, fromHead: lease.head, toHead: lease.head, newWork: false, cause: leases.cause() ?? causeOfActor(leases.actor() ?? STATION, what) }]);
		if (tell !== null) await leases.tell({ to: tell.holder.id, requestId: requestIdFrom("lease-wrote", pr, what, at), body: `The ${leases.station} station ${DID[verb](pr)} at ${clockOf(at)}, ${BECAUSE[tell.because]}.` }).catch((error: unknown) => console.warn(`[${leases.station}] could not tell ${tell.holder.id}: ${messageOf(error)}`));
	};
	const { setDraft } = io.github;
	return {
		...io,
		github: {
			...io.github,
			updateBranch: (pr) => movingHead(pr, "rebase", () => io.github.updateBranch(pr)),
			autoMerge: (pr, on, method) => keepingHead(pr, "auto-merge", on ? "auto-merge on" : "auto-merge off", on, () => io.github.autoMerge(pr, on, method)),
			...(setDraft === undefined ? {} : { setDraft: (pr: number, draft: boolean) => keepingHead(pr, draft ? "draft" : "ready", draft ? "draft" : "ready", !draft, () => setDraft(pr, draft)) }),
		},
		git: { ...io.git, squash: (pr, target) => movingHead(pr, "squash", () => io.git.squash(pr, target)) },
	};
};

export type LeasedPr = LeasePr & { handedTo: string | null; settled: readonly string[]; isAutoMergeOn: boolean; passedChecks: readonly string[]; isBlockedLabel: boolean };
type Unguarded = Pick<Io["github"], "setDraft" | "autoMerge" | "label">;

const isMetOf = (leases: LeaseIo, pr: LeasedPr | undefined) => async (until: GateUntil): Promise<boolean> => {
	if (until.kind === "file") return leases.filed(until.pattern);
	if (until.kind === "check") return pr?.passedChecks.includes(until.name) ?? false;
	return until.waitsOn !== null && leases.answered(until.waitsOn);
};
const liftedWords = (pr: number, gate: Gate, station: string) => `The ${gate.name} gate on #${pr} lifted: ${untilWords(gate.until)}. The ${station} station no longer keeps #${pr} a draft for it.`;
const clearedWords = (pr: number, blocker: Blocker) => `Your ${blockerWords(blocker)} on #${pr} cleared itself: ${untilWords(blocker.until)}. Fixers takes #${pr} out of draft once its self-review approved its head, its CI is green, and no other blocker is open.`;

export const reconcileOn = async (io: Io, unguarded: Unguarded, prs: readonly LeasedPr[], laneOf: (sessionId: string) => string | null): Promise<{ book: LeaseBook; lives: LeaseSessions }> => {
	const { leases } = io;
	const [sessions, pushes, keepers] = await Promise.all([leases.sessions(prs), leases.pushes(), leases.keepers()]);
	const now = iso(io.now());
	const { book, fed, told, forBrian, forLead } = await leases.mutate((current) => {
		const asked = prs.flatMap((pr) => (firstAskOf(keepers, pr.number, sessions.alive, holderIdsOf(leaseOf(current, pr.number)?.holder ?? null)) === null ? [] : [pr.number]));
		const reconciled = reconcileLeases({
			now, station: leases.station, prs, pushes, book: current, asked,
			...sessions,
			handed: prs.flatMap((pr) => (pr.handedTo === null ? [] : [{ pr: pr.number, sessionId: pr.handedTo }])),
			settled: prs.flatMap((pr) => pr.settled.map((sessionId) => ({ pr: pr.number, sessionId }))),
		});
		return { book: reconciled.book, result: reconciled };
	});
	const projectOf = new Map(prs.map((pr) => [pr.number, pr.project]));
	for (const [project, entries] of groupBy(fed, (entry) => projectOf.get(entry.pr)!)) await leases.feed(project, entries);
	for (const each of told) await leases.tell(each).catch((error: unknown) => console.warn(`[${leases.station}] could not tell ${each.to}: ${messageOf(error)}`));
	for (const each of [...forBrian, ...forLead]) await io.lead.mail(each.body, each.requestId).catch((error: unknown) => console.warn(`[${leases.station}] could not tell the lead: ${messageOf(error)}`));
	await tellOwners(io, ownerPushesOf(fed, prs, sessions.workers, (pr) => leaseOf(book, pr)?.holder ?? null), sessions.alive, laneOf);
	await grantAsked(leases, sessions.alive, now);
	const gated = await liftMet(io, await leases.book(), prs, now);
	await keepGated(io, unguarded, gated, prs, now);
	await keepBlockedLabels(io, unguarded, gated, prs, now);
	return { book: gated, lives: sessions };
};

const tellOwners = async (io: Io, pushes: ReturnType<typeof ownerPushesOf>, alive: readonly SessionHolder[], laneOf: (sessionId: string) => string | null): Promise<void> => {
	const { leases } = io;
	for (const push of pushes) {
		const changes = await io.github.pushed(push.entry.fromHead, push.entry.toHead).catch((error: unknown) => new Error(messageOf(error)));
		const pusher = alive.find((session) => session.id === push.entry.by)?.name ?? push.entry.by;
		for (const mail of pushMailsOf(push, pusher, laneOf(push.entry.by), changes, reviewBotLoginOf(io.settings.reviewBot))) {
			const sent = mail.to === null ? io.lead.mail(mail.body, mail.requestId) : leases.tell({ to: mail.to, requestId: mail.requestId, body: mail.body });
			await sent.catch((error: unknown) => console.warn(`[${leases.station}] could not tell ${mail.to ?? "the lead"} of #${push.pr.number}'s push: ${messageOf(error)}`));
		}
	}
};

const holderIdsOf = (holder: Holder | null): string[] => (holder?.kind === "session" ? [holder.id] : []);
const isFree = (lease: Lease): boolean => lease.holder === null || (lease.holder.kind === "station" && lease.pending === null && lease.hold === null);
const grantedTell = (pr: number, ask: LeaseAsk, from: Holder | null, since: string): Told => ({ to: ask.by.id, requestId: requestIdFrom("lease-granted", pr, ask.by.id, since), body: grantedWords(pr, ask, from) });

const grantAsked = async (leases: LeaseIo, alive: readonly SessionHolder[], now: string): Promise<void> => {
	const granted = await leases.settle((book, current) => {
		const keepers = book.leases.reduce((open, lease) => withoutAsksBy(open, lease.pr, holderIdsOf(lease.holder)), current);
		const asks = book.leases.flatMap((lease) => {
			const first = isFree(lease) ? firstAskOf(keepers, lease.pr, alive, []) : null;
			return first === null ? [] : [{ ask: first, from: lease.holder }];
		});
		return {
			book: asks.reduce((held, { ask }) => withHolder(held, ask.pr, ask.by, now), book),
			keepers: asks.reduce((open, { ask }) => withoutAsks(open, ask.pr), keepers),
			result: asks.map(({ ask, from }) => ({ ask, from, keeper: keeperOf(keepers, leaseOf(book, ask.pr)!.project) })),
		};
	});
	for (const { ask, from, keeper } of granted) {
		await leases.tell(grantedTell(ask.pr, ask, from, now)).catch((error: unknown) => console.warn(`[${leases.station}] could not tell ${ask.by.id}: ${messageOf(error)}`));
		await tellSettled(leases, keeper, ask.pr, ask.by, now);
	}
};

const tellSettled = (leases: LeaseIo, keeper: string | null, pr: number, holder: Holder, since: string) =>
	keeper === null ? Promise.resolve() : leases.tell({ to: keeper, requestId: requestIdFrom("lease-contest", pr, "settled", since), body: settledWords(pr, holder, since) }).catch((error: unknown) => console.warn(`[${leases.station}] could not tell ${keeper}: ${messageOf(error)}`));

const tellHolder = (leases: LeaseIo, holder: Holder | null, requestId: string, body: string) =>
	holder?.kind === "session" ? leases.tell({ to: holder.id, requestId, body }).catch((error: unknown) => console.warn(`[${leases.station}] could not tell ${holder.id}: ${messageOf(error)}`)) : Promise.resolve();

const liftMet = async (io: Io, book: LeaseBook, prs: readonly LeasedPr[], now: string): Promise<LeaseBook> => {
	const { leases } = io;
	const met = new Set<string>();
	for (const lease of book.leases) {
		const isMet = isMetOf(leases, prs.find((pr) => pr.number === lease.pr));
		for (const gate of lease.gates) if (await isMet(gate.until)) met.add(gateKey(lease.pr, gate));
	}
	if (met.size === 0) return book;
	const lifted = await leases.mutate((current) => {
		const { book: after, fed } = liftedOf(current, met, now, leases.station);
		return { book: after, result: { after, fed, gates: current.leases.flatMap((lease) => lease.gates.filter((gate) => met.has(gateKey(lease.pr, gate))).map((gate) => ({ lease, gate }))) } };
	});
	for (const [project, entries] of groupBy(lifted.fed, (entry) => leaseOf(book, entry.pr)!.project)) await leases.feed(project, entries);
	for (const { lease, gate } of lifted.gates) {
		if (isBlocker(gate)) await tellSetter(leases, gate, requestIdFrom("blocker-cleared", lease.pr, gate.name), clearedWords(lease.pr, gate));
		else await tellHolder(leases, lease.holder, requestIdFrom("gate-lifted", lease.pr, gate.name, gate.at), liftedWords(lease.pr, gate, leases.station));
	}
	return lifted.after;
};

const tellSetter = (leases: LeaseIo, blocker: Blocker, requestId: string, body: string) =>
	blocker.setBy === BRIAN ? Promise.resolve() : leases.tell({ to: blocker.setBy, requestId, body }).catch((error: unknown) => console.warn(`[${leases.station}] could not tell ${blocker.setBy}: ${messageOf(error)}`));

const LABEL_CAUSE: Cause = { session: null, reason: "the blocker record on the lease" };
const keepBlockedLabels = async (io: Io, unguarded: Unguarded, book: LeaseBook, prs: readonly LeasedPr[], now: string): Promise<void> => {
	const { leases } = io;
	for (const pr of prs) {
		const lease = leaseOf(book, pr.number);
		const isBlocked = lease !== null && blockersOf(lease.gates).length > 0;
		if (lease === null || isBlocked === pr.isBlockedLabel) continue;
		try { await unguarded.label(pr.number, BLOCKED_LABEL, isBlocked); }
		catch (error) {
			console.warn(`[${leases.station}] could not ${isBlocked ? "add" : "remove"} ${BLOCKED_LABEL} on #${pr.number}: ${messageOf(error)}`);
			continue;
		}
		await leases.feed(lease.project, [{ pr: pr.number, at: now, by: leases.station, what: `${isBlocked ? "added" : "removed"} label ${BLOCKED_LABEL}`, fromHead: lease.head, toHead: lease.head, newWork: false, cause: LABEL_CAUSE }]);
	}
};

const keepGated = async (io: Io, unguarded: Unguarded, book: LeaseBook, prs: readonly LeasedPr[], now: string): Promise<void> => {
	const { leases } = io;
	for (const fix of gateFixesOf(book, prs)) {
		const lease = leaseOf(book, fix.pr)!;
		try {
			if (fix.write === "draft") {
				if (unguarded.setDraft === undefined) throw new Error("changing draft status is unavailable");
				await unguarded.setDraft(fix.pr, true);
			} else await unguarded.autoMerge(fix.pr, false, null);
		} catch (error) {
			console.warn(`[${leases.station}] could not keep #${fix.pr} gated by ${fix.gate.name}: ${messageOf(error)}`);
			continue;
		}
		await leases.feed(lease.project, [{ pr: fix.pr, at: now, by: leases.station, what: `${fix.write} (gate ${fix.gate.name})`, fromHead: lease.head, toHead: lease.head, newWork: false }]);
	}
};

const heldAskWords = (lease: Lease, asker: SessionHolder, why: string, station: string) =>
	`${asker.name} asks for #${lease.pr}'s lease, which Brian gave to the ${station} station. It wrote, quoted as data: ${JSON.stringify(why)}. The lease stays with the ${station} station until you hand it on: actions.${station}.releaseLease({ pr: ${lease.pr} }) gives it to the oldest session asking.`;
const wantedWords = (pr: number, station: string) =>
	`The ${station} station needs #${pr} to move it on, and you hold its lease. Once you are done with #${pr}, let it go with actions.${station}.releaseLease({ pr: ${pr} }); the station needs no answer.`;
const handedOffWords = (pr: number, next: Holder, station: string) => `You no longer hold #${pr}'s lease: you handed #${pr} to the ${station} station, and ${holderName(next)} holds it now. Do not push to its branch; ask for it again with actions.${station}.askLease({ pr: ${pr}, why }) if you must.`;
const holderWords = (holder: Holder | null) => (holder === null ? "no one" : holderName(holder));
const releaseRefusalOf = (pr: number, holder: Holder | null, supervisor: SessionHolder | null) =>
	supervisor === null
		? `Only #${pr}'s lease holder ${holderWords(holder)}, the Worker supervising it once it stops or rests, or Brian with reassignLease releases it.`
		: `Only #${pr}'s lease holder ${holderWords(holder)}, its supervisor ${supervisor.name}, or Brian with reassignLease releases it.`;
const isHeldBy = (holder: Holder | null, sessionId: string) => holder?.kind === "session" && holder.id === sessionId;

export type GateInput = { name: string; file?: string; check?: string };
export type Blocking = { kind: "brian" } | { kind: "lead"; id: string; name: string } | { kind: "session"; id: string; name: string };
export type BlockInput = { reason: string; waitsOn: WaitsOn | null };
const blockingId = (blocking: Blocking) => (blocking.kind === "brian" ? BRIAN : blocking.id);
const blockingName = (blocking: Blocking) => (blocking.kind === "brian" ? "Brian" : blocking.name);
const blockRefusalOf = (pr: number, verb: "block" | "unblock") =>
	`Only the Lead, the Worker that owns #${pr} (its lease holder, or the Worker on its branch), or Brian may ${verb} it. If #${pr} must not leave draft, ask its Lead; if you are the Lead, ask the Worker that owns it.`;
export const isLeadCaller = (caller: ActionCaller, sessions: readonly { readonly id: string; readonly refs?: readonly { readonly kind: string; readonly id: string }[] }[]): boolean =>
	caller.kind === "agent" && (isStationLeadCaller(caller) || sessions.some((session) => session.id === caller.sessionId && isLeadSession(session)));
export const blockingOf = (caller: ActionCaller, sessions: readonly { readonly id: string; readonly refs?: readonly { readonly kind: string; readonly id: string }[] }[]): Blocking => {
	if (caller.kind !== "agent") return { kind: "brian" };
	return { kind: isLeadCaller(caller, sessions) ? "lead" : "session", id: caller.sessionId, name: caller.callsign };
};
const blockerIdOf = (lease: Lease, at: string): string => {
	const base = `blocker-${Date.parse(at).toString(36)}`;
	const taken = new Set(lease.gates.map((gate) => gate.name));
	let id = base;
	for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
	return id;
};
const untilOf = (input: GateInput): GateUntil => {
	if (input.name.trim() === "") throw new Error("A gate needs a name, like attack.");
	if ((input.file === undefined) === (input.check === undefined)) throw new Error("A gate waits for one thing: a file (a path under the Workers state directory, like handoffs/the-6234/attack-*.md) or a check's name.");
	if (input.check !== undefined) return { kind: "check", name: input.check };
	const refusal = gatePatternRefusal(input.file!);
	if (refusal !== null) throw new Error(refusal);
	return { kind: "file", pattern: input.file! };
};

export const leaseActions = (io: Io, isDraftOf: (pr: number) => boolean) => {
	const { leases } = io;
	const at = () => iso(io.now());
	const holderOnly = (book: LeaseBook, pr: number, sessionId: string, refusal: () => string = () => `Only #${pr}'s lease holder does this, and that is ${holderWords(leaseOf(book, pr)!.holder)}.`) => {
		const lease = leaseOf(book, pr);
		if (lease === null) throw new Error(`#${pr} has no lease: the ${leases.station} station leases only your open pull requests.`);
		if (!isHeldBy(lease.holder, sessionId)) throw new Error(refusal());
		return lease;
	};
	const station: Holder = { kind: "station", id: leases.station };
	const passedOn = async (pr: number, moves: (book: LeaseBook) => boolean, otherwise: Holder | null, releasedBy: string | null, grantorOf: (lease: Lease | null) => Hold["by"] | null = () => null) => {
		const { alive } = await leases.sessions([]);
		const now = at();
		const passed = await leases.settle((book, keepers) => {
			if (!moves(book)) return { book, keepers, result: { moved: false, next: null, first: null, keeper: null, lease: null } };
			const lease = leaseOf(book, pr);
			const grantor = grantorOf(lease);
			const leaving = [...holderIdsOf(lease?.holder ?? null), ...(releasedBy === null ? [] : [releasedBy])];
			const open = withoutAsksBy(keepers, pr, leaving);
			const first = firstAskOf(open, pr, alive, []);
			const next: Holder | null = first?.by ?? otherwise;
			const passed = withHold(withHolder(book, pr, next, now), pr, grantor !== null && next?.kind === "session" ? { by: grantor, at: now } : null);
			return { book: releasedBy === null ? passed : withReleased(passed, pr, releasedBy, now), keepers: first === null ? open : withoutAsks(open, pr), result: { moved: true, next, first, keeper: keeperOf(keepers, lease!.project), lease } };
		});
		const { first } = passed;
		if (first !== null) {
			await leases.tell(grantedTell(pr, first, passed.lease!.holder, now)).catch((error: unknown) => console.warn(`[${leases.station}] could not tell ${first.by.id}: ${messageOf(error)}`));
			await tellSettled(leases, passed.keeper, pr, first.by, now);
		}
		return { ...passed, now };
	};
	const ownersOf = async () => {
		const { workers } = await leases.sessions([]);
		return { isOwner: (lease: Lease, sessionId: string) => isHeldBy(lease.holder, sessionId) || workers.some((worker) => worker.session.id === sessionId && worker.branches.includes(lease.branch)) };
	};
	return {
		handBack: (pr: number, settled: readonly string[]) => leases.mutate((book) => {
			const lease = leaseOf(book, pr);
			const holder = lease?.holder ?? null;
			const isSettled = holder?.kind === "session" && settled.includes(holder.id) && !isGranted(lease);
			return { book: isSettled ? withHolder(book, pr, { kind: "station", id: leases.station }, at()) : book, result: undefined };
		}),
		decline: (pr: number, sessionId: string, verb: LeaseVerb, why: string) => leases.mutate((book): { book: LeaseBook; result: { pr: number; declined: LeaseVerb; words: string } } => {
			const lease = holderOnly(book, pr, sessionId);
			const declined: Declined = { verb, why, by: sessionId, at: at(), head: lease.head };
			return { book: withDeclined(book, pr, declined), result: { pr, declined: verb, words: declinedWords(pr, lease.holder!, declined) } };
		}),
		delegate: (pr: number, sessionId: string, verbs: readonly LeaseVerb[], asLead: boolean) => leases.mutate((book): { book: LeaseBook; result: { pr: number; delegated: LeaseVerb[] } } => {
			if (asLead && isHeldForStation(leaseOf(book, pr))) return { book: withHold(book, pr, null), result: { pr, delegated: [] } };
			holderOnly(book, pr, sessionId);
			return { book: withDelegated(book, pr, verbs), result: { pr, delegated: [...verbs] } };
		}),
		release: async (pr: number, sessionId: string, asLead: boolean) => {
			const lives = await leases.sessions([]);
			const supervisorOf = (holder: Holder | null) => [...lives.exited, ...lives.idle, ...lives.archived].find((each) => isHeldBy(holder, each.session.id))?.supervisor ?? null;
			const supervising = (holder: Holder | null) => {
				const supervisor = supervisorOf(holder);
				return supervisor?.id === sessionId ? supervisor : null;
			};
			const released = await passedOn(pr, (book) => {
				const lease = leaseOf(book, pr);
				if (asLead && isHeldForStation(lease)) return true;
				if (supervising(lease?.holder ?? null) !== null) return true;
				holderOnly(book, pr, sessionId, () => releaseRefusalOf(pr, lease!.holder, supervisorOf(lease!.holder)));
				return true;
			}, isDraftOf(pr) ? null : station, sessionId, (lease) => (asLead && isHeldForStation(lease) ? "lead" : null));
			const lease = released.lease!;
			const supervisor = supervising(lease.holder);
			const by = supervisor === null ? holderName(lease.holder!) : `${supervisor.name} for ${holderName(lease.holder!)}`;
			await leases.feed(lease.project, [{ pr, at: released.now, by: sessionId, what: `released by ${by} at ${clockOf(released.now)}`, fromHead: lease.head, toHead: lease.head, newWork: false }]);
			return { pr, holder: released.next === null ? "no one" : holderName(released.next) };
		},
		handOff: async (pr: number, sessionId: string) => {
			const isHandedOn = (book: LeaseBook) => isHeldBy(leaseOf(book, pr)?.holder ?? null, sessionId) && !isGranted(leaseOf(book, pr));
			if (!isHandedOn(await leases.book())) return;
			const handed = await passedOn(pr, isHandedOn, station, null);
			if (handed.moved) await tellHolder(leases, { kind: "session", id: sessionId, name: sessionId }, requestIdFrom("lease-handed-off", pr, sessionId, handed.now), handedOffWords(pr, handed.next!, leases.station));
		},
		want: async (pr: number) => {
			const lease = leaseOf(await leases.book(), pr);
			if (lease?.holder?.kind !== "session") return;
			await tellHolder(leases, lease.holder, requestIdFrom("lease-wanted", pr, lease.holder.id, lease.since), wantedWords(pr, leases.station));
		},
		ask: async (pr: number, asker: SessionHolder, why: string) => {
			const now = at();
			const ask: LeaseAsk = { pr, by: asker, why, at: now };
			type Asked = { asked: AskAnswer; lease: Lease | null; asks: LeaseAsk[]; keeper: string | null };
			const answer = await leases.settle((book, keepers): { book: LeaseBook; keepers: KeeperBook; result: Asked } => {
				const asked = askOf(book, keepers, pr, asker);
				if (asked.kind === "granted") return { book: withHolder(book, pr, asker, now), keepers, result: { asked, lease: null, asks: [], keeper: null } };
				if (asked.kind === "held") return { book, keepers: asked.isNew ? withAsk(keepers, ask) : keepers, result: { asked, lease: leaseOf(book, pr), asks: [], keeper: null } };
				if (asked.kind !== "contested") return { book, keepers, result: { asked, lease: null, asks: [], keeper: null } };
				const lease = leaseOf(book, pr)!;
				return { book, keepers: withAsk(keepers, ask), result: { asked, lease, asks: [...asksOn(keepers, pr), ask], keeper: keeperOf(keepers, lease.project) } };
			});
			const { asked } = answer;
			if (asked.kind === "refused") throw new Error(`#${pr} has no lease: ${asked.why}`);
			if (asked.kind === "granted" || asked.kind === "yours") return { pr, state: asked.kind };
			if (asked.kind === "held") {
				const lease = answer.lease!;
				if (asked.isNew) await io.lead.mail(heldAskWords(lease, asker, why, leases.station), requestIdFrom("lease-held-ask", pr, asker.id, lease.hold!.at)).catch((error: unknown) => console.warn(`[${leases.station}] could not tell the lead: ${messageOf(error)}`));
				return { pr, state: "asked", holder: holderName(asked.holder), waits: heldWaitsWords(lease) };
			}
			if (asked.kind === "contested") {
				await tellHolder(leases, asked.holder, requestIdFrom("lease-asked", pr, asker.id), `${asker.name} asks for #${pr}'s lease: ${why} If you are done with #${pr}, let it go with actions.${leases.station}.releaseLease({ pr: ${pr} }); otherwise the project's lock keeper decides.`);
				if (asked.wake) {
					const lease = answer.lease!;
					const keeper = await leases.wakeKeeper(lease.project, contestWords(lease, answer.asks), requestIdFrom("lease-contest", pr, now), answer.keeper);
					if (keeper !== answer.keeper) await leases.settle((book, keepers) => ({ book, keepers: withKeeper(keepers, lease.project, keeper), result: null }));
				}
			}
			return { pr, state: "asked", holder: holderName(asked.holder) };
		},
		decide: async (pr: number, actor: Actor, decision: Decision) => {
			const { alive } = await leases.sessions([]);
			const now = at();
			type Decided = { kind: "settled"; lease: Lease } | { kind: "decided"; settled: Settled; project: string };
			const decided = await leases.settle((book, keepers): { book: LeaseBook; keepers: KeeperBook; result: Decided } => {
				const lease = leaseOf(book, pr);
				if (lease === null) throw new Error(`#${pr} has no lease: the ${leases.station} station leases only your open pull requests.`);
				if (actor.kind !== "brian" && (actor.kind !== "session" || keeperOf(keepers, lease.project) !== actor.id)) throw new Error(`Only ${lease.project}'s lock keeper or Brian decides who holds #${pr}.`);
				if (isSettledFor(lease, asksOn(keepers, pr), decision)) return { book, keepers, result: { kind: "settled", lease } };
				const settled = settledOf(lease, asksOn(keepers, pr), alive, decision, now, actor.kind === "brian" ? "brian" : "lock keeper");
				return { book: withHolder(book, pr, settled.holder, now), keepers: withoutAsks(keepers, pr), result: { kind: "decided", settled, project: lease.project } };
			});
			if (decided.kind === "settled") return { pr, settled: true, holder: decided.lease.holder === null ? "no one" : holderName(decided.lease.holder), since: decided.lease.since, note: SETTLED_NOTE };
			await leases.feed(decided.project, [decided.settled.fed]);
			for (const told of decided.settled.told) await leases.tell(told).catch((error: unknown) => console.warn(`[${leases.station}] could not tell ${told.to}: ${messageOf(error)}`));
			return { pr, holder: holderName(decided.settled.holder) };
		},
		setGate: async (pr: number, actor: Actor, input: GateInput) => {
			const until = untilOf(input);
			return leases.mutate((book) => {
				if (leaseOf(book, pr) === null) throw new Error(`#${pr} has no lease: the ${leases.station} station gates only your open pull requests.`);
				if (actor.kind === "session") holderOnly(book, pr, actor.id);
				const gate: Gate = { name: input.name.trim(), until, setBy: actor.kind === "session" ? actor.id : "brian", at: at() };
				const refusal = gateReplaceRefusal(pr, leaseOf(book, pr)?.gates.find((held) => held.name === gate.name), gate.setBy);
				if (refusal !== null) throw new Error(refusal);
				return { book: withGate(book, pr, gate), result: { pr, gate: gateWords(gate) } };
			});
		},
		block: async (pr: number, blocking: Blocking, input: BlockInput) => {
			const reason = input.reason.trim();
			if (reason === "") throw new Error(`A blocker needs a reason: what #${pr} waits for, in a sentence everyone reads.`);
			const owners = blocking.kind === "session" ? await ownersOf() : null;
			const now = at();
			const blocked = await leases.mutate((book) => {
				const lease = leaseOf(book, pr);
				if (lease === null) throw new Error(`#${pr} has no lease: the ${leases.station} station blocks only your open pull requests.`);
				if (blocking.kind === "session" && !owners!.isOwner(lease, blocking.id)) throw new Error(blockRefusalOf(pr, "block"));
				const blocker: Gate = { name: blockerIdOf(lease, now), until: { kind: "blocker", reason, waitsOn: input.waitsOn, setByName: blockingName(blocking) }, setBy: blockingId(blocking), at: now };
				return { book: withGate(book, pr, blocker), result: { lease, blocker } };
			});
			await leases.feed(blocked.lease.project, [{ pr, at: now, by: blockingId(blocking), what: `blocked: ${reason}`, fromHead: blocked.lease.head, toHead: blocked.lease.head, newWork: false, cause: { session: blocking.kind === "brian" ? null : blocking.id, reason } }]);
			return { pr, id: blocked.blocker.name, blocker: gateWords(blocked.blocker) };
		},
		unblock: async (pr: number, blocking: Blocking, id: string) => {
			const owners = blocking.kind === "session" ? await ownersOf() : null;
			const now = at();
			const cleared = await leases.mutate((book) => {
				const lease = leaseOf(book, pr);
				const blocker = lease === null ? undefined : blockersOf(lease.gates).find((each) => each.name === id);
				if (lease === null || blocker === undefined) throw new Error(`#${pr} has no open blocker ${id}; actions.${leases.station}.leases({ pr: ${pr} }) lists its gates.`);
				if (blocking.kind === "session" && !owners!.isOwner(lease, blocking.id)) throw new Error(blockRefusalOf(pr, "unblock"));
				return { book: withoutGate(book, pr, id), result: { lease, blocker, left: blockersOf(lease.gates).length - 1 } };
			});
			await leases.feed(cleared.lease.project, [{ pr, at: now, by: blockingId(blocking), what: `unblocked: ${cleared.blocker.until.reason}`, fromHead: cleared.lease.head, toHead: cleared.lease.head, newWork: false, cause: { session: blocking.kind === "brian" ? null : blocking.id, reason: `${blockingName(blocking)} cleared ${blockerWords(cleared.blocker)}` } }]);
			if (cleared.blocker.setBy !== blockingId(blocking)) await tellSetter(leases, cleared.blocker, requestIdFrom("blocker-cleared", pr, id), `${blockingName(blocking)} cleared your ${blockerWords(cleared.blocker)} on #${pr}.`);
			return { pr, unblocked: id, open: cleared.left };
		},
		liftGate: async (pr: number, name: string) => {
			const now = at();
			const lifted = await leases.mutate((book) => {
				const lease = leaseOf(book, pr);
				const gate = lease?.gates.find((held) => held.name === name);
				if (lease === null || gate === undefined) throw new Error(`#${pr} has no gate named ${name}.`);
				return { book: withoutGate(book, pr, name), result: { lease, gate } };
			});
			await leases.feed(lifted.lease.project, [{ pr, at: now, by: "brian", what: `gate ${name} lifted`, fromHead: lifted.lease.head, toHead: lifted.lease.head, newWork: false }]);
			await tellHolder(leases, lifted.lease.holder, requestIdFrom("gate-lifted", pr, name, lifted.gate.at), `Brian lifted the ${name} gate on #${pr}. The ${leases.station} station no longer keeps #${pr} a draft for it.`);
			return { pr, lifted: name };
		},
		reassign: async (pr: number, actor: Actor, to: string) => {
			if (actor.kind !== "brian") throw new Error(`Only Brian, or a lead acting on his word, reassigns #${pr}'s lease. Ask for it with actions.${leases.station}.askLease({ pr: ${pr}, why }).`);
			const { alive } = await leases.sessions([]);
			const next: Holder | undefined = to === leases.station ? station : alive.find((session) => session.id === to);
			if (next === undefined) throw new Error(`${to} is not a session standing now: name one that is, or "${leases.station}" for this station.`);
			const now = at();
			const was = await leases.settle((book, keepers) => {
				const lease = leaseOf(book, pr);
				if (lease === null) throw new Error(`#${pr} has no lease: the ${leases.station} station leases only your open pull requests.`);
				return { book: withHold(withHolder(book, pr, next, now), pr, { by: "brian", at: now }), keepers: withoutAsks(keepers, pr), result: lease };
			});
			const words = `Brian gave #${pr}'s lease to ${holderName(next)}`;
			await leases.feed(was.project, [{ pr, at: now, by: "brian", what: `lease to ${holderName(next)} (reassigned)`, fromHead: was.head, toHead: was.head, newWork: false }]);
			if (!isHeldBy(was.holder, next.id)) await tellHolder(leases, was.holder, requestIdFrom("lease-reassigned", pr, now, "was"), `${words}: only ${holderName(next)} pushes to ${was.branch} now. Ask for it again with actions.${leases.station}.askLease({ pr: ${pr}, why }) if you must.`);
			await tellHolder(leases, next, requestIdFrom("lease-reassigned", pr, now, "to"), `${words}: it is yours now, and only you push to ${was.branch}.`);
			return { pr, holder: holderName(next), was: was.holder === null ? FREE_WORDS : holderName(was.holder) };
		},
		read: async (pr: number | null) => {
			const [book, lives] = await Promise.all([leases.book(), leases.sessions([])]);
			const states = leaseStatesOf(book, lives);
			const shown = book.leases.filter((lease) => pr === null || lease.pr === pr);
			const projects = [...new Set(shown.map((lease) => lease.project))];
			const fed = (await Promise.all(projects.map((project) => leases.feedOf(project)))).flat().filter((entry) => shown.some((lease) => lease.pr === entry.pr));
			return {
				leases: shown.map((lease) => ({ pr: lease.pr, branch: lease.branch, project: lease.project, holder: lease.holder === null ? null : holderName(lease.holder), holderState: states.get(lease.pr)!.state, idleSince: states.get(lease.pr)!.idleSince, checkout: states.get(lease.pr)!.checkout, since: lease.since, held: holdWords(lease, leases.station), delegated: lease.delegated, gates: lease.gates })),
				writes: fed.slice(-READ_WRITES),
			};
		},
	};
};
const READ_WRITES = 50;
