import { isRecord } from "./decode";
import { readJsonLines } from "./json-lines";
import { isRuleBook, NO_RULES, ruleBookOf, type RuleBook, type StoredRuleBook } from "./merge-rules";
import { restacksOf, restackTold } from "./pr-restacks";
import { requestIdFrom } from "./request-id";

export type SessionHolder = { kind: "session"; id: string; name: string };
export type StationHolder = { kind: "station"; id: string };
export type Holder = SessionHolder | StationHolder;
export const LEASE_VERBS = ["rebase", "squash", "draft", "ready", "auto-merge", "merge"] as const;
export type LeaseVerb = (typeof LEASE_VERBS)[number];
const isLeaseVerb = (verb: string): verb is LeaseVerb => LEASE_VERBS.some((known) => known === verb);
export const leaseVerbsOf = (verbs: readonly string[]): LeaseVerb[] => {
	const unknown = verbs.filter((verb) => !isLeaseVerb(verb));
	if (unknown.length > 0) throw new Error(`${unknown.join(", ")} is not a write Fixers makes; choose from ${LEASE_VERBS.join(", ")}.`);
	return verbs.filter(isLeaseVerb);
};
export type WaitsOn = { kind: "decision" | "ask"; id: string };
export type BlockerUntil = { kind: "blocker"; reason: string; waitsOn: WaitsOn | null; setByName: string };
export type GateUntil = { kind: "file"; pattern: string } | { kind: "check"; name: string } | BlockerUntil;
export type Gate = { name: string; until: GateUntil; setBy: string; at: string };
export type PendingWrite = { by: string; what: "rebase" | "squash"; tell: string | null; because: Because; at: string };
export type Released = { sessionId: string; at: string };
export type Kept = { since: string; asked: string | null };
export type Hold = { by: "brian" | "lead"; at: string };
export type Declined = { verb: LeaseVerb; why: string; by: string; at: string; head: string };
export type Lease = { pr: number; branch: string; project: string; holder: Holder | null; since: string; head: string; headAt: string; delegated: LeaseVerb[]; gates: Gate[]; rules: RuleBook; pending: PendingWrite | null; released: Released[]; woke: string | null; kept: Kept | null; hold: Hold | null; declined: Declined[] };
export type LeaseBook = { version: 1; leases: Lease[] };
export type Cause = { session: string | null; reason: string };
export type FeedEntry = { pr: number; at: string; by: string; what: string; fromHead: string; toHead: string; newWork: boolean; cause?: Cause };
export type Told = { to: string; requestId: string; body: string };
export type PushRecord = { at: string; sessionId: string; branches: string[] };

export const EMPTY_BOOK: LeaseBook = { version: 1, leases: [] };
export const UNATTRIBUTED = "unattributed";


const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";
const isHolder = (value: unknown): value is Holder =>
	isRecord(value) && isWord(value.id) && ((value.kind === "session" && isWord(value.name)) || value.kind === "station");
const isWaitsOn = (value: unknown): value is WaitsOn => isRecord(value) && (value.kind === "decision" || value.kind === "ask") && isWord(value.id);
const isUntil = (value: unknown): value is GateUntil =>
	isRecord(value) && ((value.kind === "file" && isWord(value.pattern)) || (value.kind === "check" && isWord(value.name)) || (value.kind === "blocker" && isWord(value.reason) && isWord(value.setByName) && (value.waitsOn === null || isWaitsOn(value.waitsOn))));
const isGate = (value: unknown): value is Gate => isRecord(value) && isWord(value.name) && isUntil(value.until) && isWord(value.setBy) && isWord(value.at);
const isPending = (value: unknown): value is PendingWrite =>
	isRecord(value) && isWord(value.by) && (value.what === "rebase" || value.what === "squash") && (value.tell === null || isWord(value.tell)) && (value.because === "delegated" || value.because === "pressed") && isWord(value.at);
const isReleased = (value: unknown): value is Released => isRecord(value) && isWord(value.sessionId) && isWord(value.at);
const isKept = (value: unknown): value is Kept => isRecord(value) && isWord(value.since) && (value.asked === null || isWord(value.asked));
const isHold = (value: unknown): value is Hold => isRecord(value) && (value.by === "brian" || value.by === "lead") && isWord(value.at);
const isDeclined = (value: unknown): value is Declined => isRecord(value) && typeof value.verb === "string" && isLeaseVerb(value.verb) && typeof value.why === "string" && isWord(value.by) && isWord(value.at) && isWord(value.head);
type StoredLease = Omit<Lease, "released" | "woke" | "rules" | "kept" | "hold" | "declined"> & { released?: Released[]; woke?: string | null; rules?: StoredRuleBook; kept?: Kept | null; hold?: Hold | null; declined?: Declined[] };
const isLease = (value: unknown): value is StoredLease =>
	isRecord(value) && Number.isInteger(value.pr) && isWord(value.branch) && isWord(value.project) && (value.holder === null || isHolder(value.holder)) &&
	isWord(value.since) && isWord(value.head) && isWord(value.headAt) &&
	Array.isArray(value.delegated) && value.delegated.every((verb) => typeof verb === "string" && isLeaseVerb(verb)) &&
	Array.isArray(value.gates) && value.gates.every(isGate) && (value.pending === null || isPending(value.pending)) &&
	(value.released === undefined || (Array.isArray(value.released) && value.released.every(isReleased))) &&
	(value.woke === undefined || value.woke === null || isWord(value.woke)) &&
	(value.rules === undefined || isRuleBook(value.rules)) &&
	(value.kept === undefined || value.kept === null || isKept(value.kept)) &&
	(value.hold === undefined || value.hold === null || isHold(value.hold)) &&
	(value.declined === undefined || (Array.isArray(value.declined) && value.declined.every(isDeclined)));

export const decodeLeaseBook = (text: string | null): LeaseBook => {
	if (text === null) return EMPTY_BOOK;
	const parsed = JSON.parse(text) as unknown;
	if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.leases) || !parsed.leases.every(isLease)) throw new Error("The PR lease book is malformed; move it aside and Fixers starts a fresh one.");
	return { version: 1, leases: parsed.leases.map((lease: StoredLease) => ({ ...lease, rules: lease.rules === undefined ? NO_RULES : ruleBookOf(lease.rules), released: lease.released ?? [], woke: lease.woke ?? null, kept: lease.kept ?? null, hold: lease.hold ?? null, declined: lease.declined ?? [] })) };
};
export const leaseBookText = (book: LeaseBook): string => `${JSON.stringify(book, null, 2)}\n`;

export const isFeedEntry = (value: unknown): value is FeedEntry =>
	isRecord(value) && Number.isInteger(value.pr) && isWord(value.at) && typeof value.by === "string" && typeof value.what === "string" &&
	typeof value.fromHead === "string" && typeof value.toHead === "string" && typeof value.newWork === "boolean" &&
	(value.cause === undefined || (isRecord(value.cause) && (value.cause.session === null || isWord(value.cause.session)) && typeof value.cause.reason === "string"));
const isPushList = (value: unknown): value is unknown[] => Array.isArray(value);
export const readPushLog = (text: string | null): { records: PushRecord[]; damaged: number } => {
	const { entries, damaged } = readJsonLines((text ?? "").replace(/\s*\n\s*/g, ""), isPushList);
	return { records: entries.flat().filter((record): record is PushRecord => isRecord(record) && isWord(record.at) && isWord(record.sessionId) && Array.isArray(record.branches) && record.branches.every(isWord)), damaged };
};
export const decodePushLog = (text: string | null): PushRecord[] => readPushLog(text).records;
const PUSH_LOG_BOUND = 200;
export const withPush = (log: readonly PushRecord[], record: PushRecord): PushRecord[] => [...log, record].slice(-PUSH_LOG_BOUND);

export const holderName = (holder: Holder): string => (holder.kind === "session" ? holder.name : `the ${holder.id} station`);
const sameHolder = (left: Holder | null, right: Holder | null): boolean => left?.kind === right?.kind && left?.id === right?.id;
const unmarkedFor = (released: readonly Released[], holder: Holder | null): Released[] => released.filter((mark) => holder?.kind !== "session" || mark.sessionId !== holder.id);
export const leaseOf = (book: LeaseBook, pr: number): Lease | null => book.leases.find((lease) => lease.pr === pr) ?? null;

export type LeasePr = { number: number; branch: string; base: string; head: string; isDraft: boolean; project: string };
export type IdleHolder = { session: SessionHolder; state: "resting" | "returned"; since: string; said: string | null; supervisor: SessionHolder | null };
export type SupervisedHolder = { session: SessionHolder; supervisor: SessionHolder | null };
export type ArchivedHolder = SupervisedHolder;
export type CheckoutGap = { sessionId: string; branch: string; ahead: number | null; behind: number | null };
export type HolderLives = {
	alive: readonly SessionHolder[];
	exited: readonly SupervisedHolder[];
	idle: readonly IdleHolder[];
	archived: readonly ArchivedHolder[];
	onBranches: readonly { session: SessionHolder; branch: string }[];
	checkouts: readonly CheckoutGap[];
};
export const IDLE_WAKE_MS = 24 * 60 * 60_000;
export const UNPUSHED_KEEP_MS = 12 * 60 * 60_000;
export const WAKE_GRACE_MS = 30 * 60_000;
export type LeaseFacts = HolderLives & {
	now: string;
	station: string;
	prs: readonly LeasePr[];
	asked: readonly number[];
	handed: readonly { pr: number; sessionId: string }[];
	settled: readonly { pr: number; sessionId: string }[];
	pushes: readonly PushRecord[];
	book: LeaseBook;
};

type HolderFacts = { pr: LeasePr; lease: Lease | null; station: StationHolder; grantPushed: boolean; handedHolder: boolean; settledHolder: boolean; standing: boolean; worker: SessionHolder | null; pusher: SessionHolder | null; idle: IdleHolder | null; archived: ArchivedHolder | null; exited: SupervisedHolder | null; ahead: number; isUnanswered: boolean; isAsked: boolean };
type HolderRow = { name: string; holds: (f: HolderFacts) => boolean; holder: (f: HolderFacts) => Holder | null };
const UNPUSHED_ROW: HolderRow = { name: "holds unpushed work", holds: (f) => f.ahead > 0, holder: (f) => f.lease!.holder };
const HOLDER_ROWS: readonly HolderRow[] = [
	{ name: "held for Fixers by Brian", holds: (f) => isHeldForStation(f.lease), holder: (f) => f.lease!.holder },
	{ name: "granted, and its holder pushed", holds: (f) => f.grantPushed, holder: (f) => f.station },
	{ name: "granted to a holder that stands", holds: (f) => isGranted(f.lease) && f.standing, holder: (f) => f.lease!.holder },
	{ name: "handed to PRs", holds: (f) => f.handedHolder, holder: (f) => f.station },
	{ name: "its own lane settled", holds: (f) => f.settledHolder, holder: (f) => f.station },
	{ name: "back in Workers", holds: (f) => f.lease?.holder?.kind === "station" && f.pr.isDraft && f.worker !== null, holder: (f) => f.worker },
	{ name: "station holds", holds: (f) => f.lease?.holder?.kind === "station", holder: (f) => f.lease!.holder },
	{ name: "holder archived", holds: (f) => f.archived !== null, holder: (f) => f.station },
	UNPUSHED_ROW,
	{ name: "resting out of draft", holds: (f) => f.idle !== null && !f.pr.isDraft, holder: (f) => f.station },
	{ name: "woken and still resting", holds: (f) => f.idle !== null && f.isUnanswered, holder: (f) => f.station },
	{ name: "holder stands", holds: (f) => f.standing, holder: (f) => f.lease!.holder },
	{ name: "pushed while unheld", holds: (f) => f.pusher !== null, holder: (f) => f.pusher },
	{ name: "Worker with commits for its branch", holds: (f) => f.worker !== null, holder: (f) => f.worker },
	{ name: "out of draft", holds: (f) => !f.pr.isDraft, holder: (f) => f.station },
	{ name: "let go", holds: () => true, holder: () => null },
];
const rowFor = (f: HolderFacts): HolderRow => HOLDER_ROWS.find((row) => row.holds(f))!;
const nextHolderOf = (f: HolderFacts, row: HolderRow): Holder | null => {
	const next = row.holder(f);
	return f.isAsked && !sameHolder(f.lease?.holder ?? null, next) ? null : next;
};

const pushOnto = (facts: LeaseFacts, branch: string, since: string): PushRecord | null =>
	facts.pushes.filter((push) => push.branches.includes(branch) && push.at >= since).at(-1) ?? null;

const short = (head: string) => head.slice(0, 8);
export const BECAUSE: Readonly<Record<Because, string>> = { delegated: "as you delegated", pressed: "because Brian pressed it" };
const STATION_DID: Readonly<Record<PendingWrite["what"], (pr: LeasePr) => string>> = {
	rebase: (pr) => `rebased #${pr.number} onto ${pr.base}`,
	squash: (pr) => `squashed #${pr.number} to one commit on ${pr.base}`,
};
const clockOf = (at: string) => at.slice(11, 16);

const movedWords = (pr: LeasePr, from: string, by: string, at: string, holders: readonly SessionHolder[]): string => {
	const who = by === UNATTRIBUTED ? "no one Tend knows pushed it (a push from outside Tend, or a Tend write that was not recorded)" : `${holders.find((holder) => holder.id === by)?.name ?? by} pushed it`;
	return `#${pr.number}'s branch ${pr.branch} moved from ${short(from)} to ${short(pr.head)} at ${clockOf(at)}: ${who}. You hold #${pr.number}; fetch origin/${pr.branch} and look at what changed before you push again.`;
};

const restWords = (idle: IdleHolder | null): string => {
	if (idle === null) return "";
	const said = idle.said === null ? "" : ` and said: ${JSON.stringify(idle.said)}`;
	return `: ${idle.session.name} came to rest at ${clockOf(idle.since)}${said}`;
};
const archivedWords = (archived: ArchivedHolder | null): string => (archived === null ? "" : `: ${archived.session.name} was archived`);
const movedOnWords = (next: Holder | null, idle: IdleHolder | null, archived: ArchivedHolder | null): string =>
	`lease to ${next === null ? "the session asking for it" : next.kind === "station" ? holderName(next) : next.name}${restWords(idle)}${archivedWords(archived)}`;

const wakeWords = (pr: LeasePr, idle: IdleHolder, station: string): string =>
	`You hold #${pr.number}'s lease and have rested since ${idle.since}. Hand it over (actions.workers.to_prs, or actions.${station}.releaseLease({ pr: ${pr.number} })), or say why you keep it. If you stay at rest, the lease goes to a session asking for it, or else to the ${station} station.`;

const isWakeDue = (lease: Lease | null, idle: IdleHolder | null, now: string): boolean =>
	lease !== null && idle !== null && (lease.woke === null || lease.woke < idle.since) && Date.parse(now) - Date.parse(idle.since) >= IDLE_WAKE_MS;
const isUnansweredWake = (lease: Lease | null, idle: IdleHolder | null, now: string): boolean =>
	lease?.woke != null && idle !== null && lease.woke >= idle.since && Date.parse(now) - Date.parse(lease.woke) >= WAKE_GRACE_MS;

const nextWords = (next: Holder | null, isAsked: boolean): string => {
	if (next !== null) return holderName(next);
	return isAsked ? "the session asking for it" : "no one";
};
const stoppedWords = (pr: LeasePr, next: string, station: string): string =>
	`You no longer hold #${pr.number}'s lease: your session stopped, so ${next} holds it now. Ask for it again with ${askLeaseCall(pr.number, station)} before you push to ${pr.branch}.`;
const droppedWords = (pr: LeasePr, worker: SessionHolder, why: string, next: string): string =>
	`${worker.name}${why}, so ${next} holds #${pr.number}'s lease now. Only its holder pushes to ${pr.branch}.`;
const dropReasonOf = (idle: IdleHolder | null, archived: ArchivedHolder | null, exited: SupervisedHolder | null): string | null => {
	if (archived !== null) return " was archived";
	if (exited !== null) return "'s session stopped";
	if (idle !== null) return " came to rest";
	return null;
};
const commitsWords = (ahead: number) => (ahead === 1 ? "1 commit" : `${ahead} commits`);
const keptWords = (pr: LeasePr, worker: SessionHolder, ahead: number, kept: Kept, letGo: string): string =>
	`${worker.name} has not run since ${kept.since} and still holds #${pr.number}'s lease, with ${commitsWords(ahead)} on ${pr.branch} not on GitHub. Keep it, or let it go with ${letGo}. Keeping it needs nothing: until someone lets it go, only ${worker.name} pushes to ${pr.branch}.`;
const isKeepAskDue = (kept: Kept, now: string): boolean => kept.asked === null && Date.parse(now) - Date.parse(kept.since) >= UNPUSHED_KEEP_MS;
export type ForBrian = { requestId: string; body: string };

const freedWords = (pr: LeasePr, archived: ArchivedHolder): string => `#${pr.number}'s lease is free: ${archived.session.name} was archived.`;

export const reconcileLeases = (facts: LeaseFacts): { book: LeaseBook; fed: FeedEntry[]; told: Told[]; forBrian: ForBrian[]; forLead: ForBrian[] } => {
	const station: StationHolder = { kind: "station", id: facts.station };
	const fed: FeedEntry[] = [];
	const told: Told[] = [];
	const forBrian: ForBrian[] = [];
	const forLead: ForBrian[] = [];
	const leases = facts.prs.map((pr): Lease => {
		const lease = leaseOf(facts.book, pr.number);
		const holding = lease?.holder ?? null;
		const push = lease === null || lease.head === pr.head ? null : pushOnto(facts, pr.branch, lease.headAt);
		const live = (id: string) => facts.alive.find((session) => session.id === id) ?? null;
		const stillReleased = (lease?.released ?? []).filter((mark) => !facts.pushes.some((pushed) => pushed.sessionId === mark.sessionId && pushed.branches.includes(pr.branch) && pushed.at >= mark.at));
		const isReleased = (id: string) => stillReleased.some((mark) => mark.sessionId === id);
		const isHanded = (id: string) => facts.handed.some((handed) => handed.pr === pr.number && handed.sessionId === id);
		const isSettled = (id: string) => facts.settled.some((settled) => settled.pr === pr.number && settled.sessionId === id);
		const handedHolder = holding?.kind === "session" && isHanded(holding.id);
		const settledHolder = holding?.kind === "session" && isSettled(holding.id);
		const idleOf = (id: string) => facts.idle.find((idle) => idle.session.id === id) ?? null;
		const idle = holding?.kind === "session" ? idleOf(holding.id) : null;
		const archived = holding?.kind === "session" ? (facts.archived.find((each) => each.session.id === holding.id) ?? null) : null;
		const exited = holding?.kind === "session" ? (facts.exited.find((each) => each.session.id === holding.id) ?? null) : null;
		const ahead = holding?.kind === "session" ? (facts.checkouts.find((each) => each.sessionId === holding.id && each.branch === pr.branch)?.ahead ?? 0) : 0;
		const standing = holding?.kind === "session" && live(holding.id) !== null;
		const hasCommitsFor = (id: string) => (facts.checkouts.find((each) => each.sessionId === id && each.branch === pr.branch)?.ahead ?? 0) > 0;
		const holderFacts: HolderFacts = {
			pr, lease, station, handedHolder,
			grantPushed: holding?.kind === "session" && isGranted(lease) && push?.sessionId === holding.id, settledHolder, idle, archived, exited, ahead, standing,
			isUnanswered: isUnansweredWake(lease, idle, facts.now),
			isAsked: facts.asked.includes(pr.number),
			worker: facts.onBranches.find((on) => on.branch === pr.branch && hasCommitsFor(on.session.id) && live(on.session.id) !== null && idleOf(on.session.id) === null && !isSettled(on.session.id) && !isHanded(on.session.id) && !isReleased(on.session.id))?.session ?? null,
			pusher: holding === null && push !== null && !isReleased(push.sessionId) ? live(push.sessionId) : null,
		};
		const row = rowFor(holderFacts);
		const holder = nextHolderOf(holderFacts, row);
		const going = nextWords(holder, holderFacts.isAsked);
		const pending = lease?.pending ?? null;
		const moved = lease !== null && lease.head !== pr.head;
		if (moved && pending !== null) {
			fed.push({ pr: pr.number, at: facts.now, by: pending.by, what: pending.what, fromHead: lease.head, toHead: pr.head, newWork: false });
			if (pending.tell !== null) told.push({ to: pending.tell, requestId: requestIdFrom("lease-wrote", pr.number, pr.head), body: `The ${facts.station} station ${STATION_DID[pending.what](pr)} at ${clockOf(pending.at)}, ${BECAUSE[pending.because]}. Fetch origin/${pr.branch} before you push again.` });
		}
		if (moved && pending === null) {
			const by = push?.sessionId ?? UNATTRIBUTED;
			fed.push({ pr: pr.number, at: facts.now, by, what: "push", fromHead: lease.head, toHead: pr.head, newWork: true });
			if (holding?.kind === "session" && holding.id !== by) told.push({ to: holding.id, requestId: requestIdFrom("lease-moved", pr.number, pr.head), body: movedWords(pr, lease.head, by, facts.now, facts.alive) });
		}
		const isSame = lease !== null && sameHolder(lease.holder, holder);
		if (!isSame && lease !== null && (idle !== null || archived !== null)) fed.push({ pr: pr.number, at: facts.now, by: facts.station, what: movedOnWords(holder, idle, archived), fromHead: lease.head, toHead: lease.head, newWork: false });
		const isKeeping = row === UNPUSHED_ROW;
		const isWaking = isSame && !isKeeping && isWakeDue(lease, idle, facts.now);
		if (isWaking) told.push({ to: idle!.session.id, requestId: requestIdFrom("lease-idle", pr.number, idle!.since), body: wakeWords(pr, idle!, facts.station) });
		const isDropped = !isSame && !handedHolder && !settledHolder && holding?.kind === "session";
		const isReleasedByHolder = isDropped && lease!.released.some((mark) => mark.sessionId === holding.id);
		if (isDropped && !isReleasedByHolder && exited !== null) told.push({ to: holding.id, requestId: requestIdFrom("lease-stopped", pr.number, holding.id, holder?.id ?? "free", lease!.since), body: stoppedWords(pr, going, facts.station) });
		const supervisor = archived?.supervisor ?? exited?.supervisor ?? idle?.supervisor ?? null;
		const reason = dropReasonOf(idle, archived, exited);
		if (isDropped && archived !== null) forLead.push({ requestId: requestIdFrom("lease-archived", pr.number, holding.id, lease!.since), body: freedWords(pr, archived) });
		if (isDropped && supervisor !== null && reason !== null) told.push({ to: supervisor.id, requestId: requestIdFrom("lease-dropped", pr.number, holding.id, holder?.id ?? "free", lease!.since), body: droppedWords(pr, holding, reason, going) });
		const isResting = !standing || idle !== null;
		const keeper = isSame && isKeeping && isResting && holding?.kind === "session" ? holding : null;
		const keptBefore = keeper === null ? null : (lease!.kept ?? { since: facts.now, asked: null });
		const isAskingToKeep = keeper !== null && keptBefore !== null && isKeepAskDue(keptBefore, facts.now);
		if (isAskingToKeep && supervisor !== null) told.push({ to: supervisor.id, requestId: requestIdFrom("lease-kept", pr.number, keptBefore.since), body: keptWords(pr, keeper, ahead, keptBefore, `actions.${facts.station}.releaseLease({ pr: ${pr.number} })`) });
		if (isAskingToKeep && supervisor === null) forBrian.push({ requestId: requestIdFrom("lease-kept", pr.number, keptBefore.since), body: keptWords(pr, keeper, ahead, keptBefore, `actions.${facts.station}.reassignLease({ pr: ${pr.number}, to: "${facts.station}" })`) });
		const kept = keptBefore === null ? null : { ...keptBefore, asked: isAskingToKeep ? facts.now : keptBefore.asked };
		return {
			pr: pr.number, branch: pr.branch, project: pr.project, holder,
			since: isSame ? lease.since : facts.now,
			head: pr.head, headAt: lease?.head === pr.head ? lease.headAt : facts.now,
			delegated: isSame ? lease.delegated : [],
			gates: lease?.gates ?? [],
			rules: lease?.rules ?? NO_RULES,
			pending: moved ? null : pending,
			released: unmarkedFor(stillReleased, holder),
			woke: isWaking ? facts.now : isSame ? lease.woke : null,
			kept,
			hold: isSame ? lease.hold : null,
			declined: (lease?.declined ?? []).filter((each) => each.head === pr.head),
		};
	});
	const book: LeaseBook = { version: 1, leases };
	return { book, fed, told: [...told, ...restacksOf(book, facts.prs, fed).map(restackTold)], forBrian, forLead };
};

export type Actor = { kind: "station" } | { kind: "brian" } | { kind: "session"; id: string };
export type Because = "delegated" | "pressed";
export type WriteDecision = { kind: "write"; tell: { holder: SessionHolder; because: Because } | null } | { kind: "take" } | { kind: "ask"; holder: Holder };
type WriteFacts = { lease: Lease | null; verb: LeaseVerb; by: string; actor: Actor };
type WriteRow = { name: string; holds: (f: WriteFacts) => boolean; decide: (f: WriteFacts) => WriteDecision };
const WRITE_ROWS: readonly WriteRow[] = [
	{ name: "not leased", holds: (f) => f.lease === null, decide: () => ({ kind: "write", tell: null }) },
	{ name: "unheld", holds: (f) => f.lease!.holder === null, decide: () => ({ kind: "take" }) },
	{ name: "held by the writer", holds: (f) => f.lease!.holder!.kind === "station" && f.lease!.holder!.id === f.by, decide: () => ({ kind: "write", tell: null }) },
	{ name: "asked for by its holder", holds: (f) => f.actor.kind === "session" && f.lease!.holder!.kind === "session" && f.lease!.holder!.id === f.actor.id, decide: () => ({ kind: "write", tell: null }) },
	{ name: "pressed by Brian", holds: (f) => f.actor.kind === "brian", decide: (f) => ({ kind: "write", tell: f.lease!.holder!.kind === "session" ? { holder: f.lease!.holder as SessionHolder, because: "pressed" } : null }) },
	{ name: "delegated", holds: (f) => f.lease!.holder!.kind === "session" && f.lease!.delegated.includes(f.verb), decide: (f) => ({ kind: "write", tell: { holder: f.lease!.holder as SessionHolder, because: "delegated" } }) },
	{ name: "held by another", holds: () => true, decide: (f) => ({ kind: "ask", holder: f.lease!.holder! }) },
];
export const writeOf = (book: LeaseBook, pr: number, verb: LeaseVerb, by: string, actor: Actor): WriteDecision => {
	const f: WriteFacts = { lease: leaseOf(book, pr), verb, by, actor };
	return WRITE_ROWS.find((row) => row.holds(f))!.decide(f);
};

export const withHolder = (book: LeaseBook, pr: number, holder: Holder | null, at: string): LeaseBook => ({
	version: 1,
	leases: book.leases.map((lease) => (lease.pr === pr && !sameHolder(lease.holder, holder) ? { ...lease, holder, since: at, delegated: [], released: unmarkedFor(lease.released, holder), woke: null, kept: null, hold: null } : lease)),
});
export const withHold = (book: LeaseBook, pr: number, hold: Hold | null): LeaseBook => ({
	version: 1,
	leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, hold } : lease)),
});
export const isHeldForStation = (lease: Lease | null): boolean => lease?.hold != null && lease.holder?.kind === "station";
/** A hold on a lease a session holds is a grant: Brian or the station's lead gave it to that session, and no pass takes it back while it stands. */
export const isGranted = (lease: Lease | null): boolean => lease?.hold != null && lease.holder?.kind === "session";
const grantorWords = (hold: Hold, station: string): string => (hold.by === "brian" ? "Brian" : `the ${station} lead`);
export const holdWords = (lease: Lease, station: string): string | null => {
	if (isHeldForStation(lease)) return `held for ${holderName(lease.holder!)} by Brian since ${clockOf(lease.hold!.at)}`;
	return isGranted(lease) ? `granted to ${holderName(lease.holder!)} by ${grantorWords(lease.hold!, station)} since ${clockOf(lease.hold!.at)}` : null;
};
/** Whether every branch a push names is a PR branch whose lease was granted to the pushing session. */
// shortcut: matches the granted lease by branch name, not by the repository the push reaches (Safety cannot map a cwd to a project); bind it to the project once Safety can resolve one.
export const isGrantedPush = (book: LeaseBook, sessionId: string, branches: readonly string[]): boolean =>
	branches.length > 0 && branches.every((branch) => book.leases.some((lease) => lease.branch === branch && isGranted(lease) && lease.holder!.id === sessionId));
export const heldWaitsWords = (lease: Lease): string => `Brian gave #${lease.pr}'s lease to ${holderName(lease.holder!)}; your ask waits for its lead or Brian.`;
export const withReleased = (book: LeaseBook, pr: number, sessionId: string, at: string): LeaseBook => ({
	version: 1,
	leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, released: [...lease.released.filter((mark) => mark.sessionId !== sessionId), { sessionId, at }] } : lease)),
});

export const FREE_WORDS = "free: the next writer takes it";
export type HolderState = "running" | "resting" | "returned" | "archived" | "stopped" | "station" | typeof FREE_WORDS;
export type LeaseState = { state: HolderState; idleSince: string | null; checkout: string | null };
const checkoutWords = (gap: CheckoutGap | undefined): string | null => {
	if (gap === undefined) return null;
	if (gap.ahead === null || gap.behind === null) return "its checkout could not be compared with GitHub";
	if (gap.ahead > 0 && gap.behind > 0) return `${commitsWords(gap.ahead)} not on GitHub, and its checkout is ${gap.behind} behind`;
	if (gap.ahead > 0) return `${commitsWords(gap.ahead)} not on GitHub`;
	return `its checkout is ${gap.behind} behind`;
};
const holderStateOf = (holder: Holder | null, lives: HolderLives): Omit<LeaseState, "checkout"> => {
	if (holder === null) return { state: FREE_WORDS, idleSince: null };
	if (holder.kind === "station") return { state: "station", idleSince: null };
	if (lives.archived.some((each) => each.session.id === holder.id)) return { state: "archived", idleSince: null };
	const idle = lives.idle.find((each) => each.session.id === holder.id);
	if (idle !== undefined) return { state: idle.state, idleSince: idle.since };
	return { state: lives.alive.some((each) => each.id === holder.id) ? "running" : "stopped", idleSince: null };
};
const stateOfLease = (lease: Lease, lives: HolderLives): LeaseState => ({
	...holderStateOf(lease.holder, lives),
	checkout: lease.holder?.kind === "session" ? checkoutWords(lives.checkouts.find((each) => each.sessionId === lease.holder!.id && each.branch === lease.branch)) : null,
});
export const leaseStatesOf = (book: LeaseBook, lives: HolderLives): Map<number, LeaseState> =>
	new Map(book.leases.map((lease) => [lease.pr, stateOfLease(lease, lives)]));
export const withPending = (book: LeaseBook, pr: number, pending: PendingWrite | null): LeaseBook => ({
	version: 1,
	leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, pending } : lease)),
});
export const withDeclined = (book: LeaseBook, pr: number, declined: Declined): LeaseBook => ({
	version: 1,
	leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, declined: [...lease.declined.filter((each) => each.verb !== declined.verb), declined] } : lease)),
});
export const declinedOf = (lease: Lease | null, verb: LeaseVerb): Declined | null =>
	lease?.holder?.kind !== "session" ? null : lease.declined.find((each) => each.verb === verb && each.head === lease.head) ?? null;
export const withDelegated = (book: LeaseBook, pr: number, verbs: readonly LeaseVerb[]): LeaseBook => ({
	version: 1,
	leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, delegated: [...verbs] } : lease)),
});

export const askLeaseCall = (pr: number, station: string): string => `actions.${station}.askLease({ pr: ${pr}, why })`;

const isCaller = (holder: Holder, caller: { sessionId: string; stationId: string }) => (holder.kind === "session" ? holder.id === caller.sessionId : holder.id === caller.stationId);
export const leasePushRefusal = (book: LeaseBook, caller: { sessionId: string; stationId: string }, branches: readonly string[], leaseStation: string): string | null => {
	const theirs = book.leases.filter((lease) => branches.includes(lease.branch) && lease.holder !== null && !isCaller(lease.holder, caller));
	const [first] = theirs;
	if (first === undefined) return null;
	return `${first.branch} is #${first.pr}'s branch, and ${holderName(first.holder!)} holds #${first.pr}'s lease: only the lease holder pushes to it. Ask for the lease with ${askLeaseCall(first.pr, leaseStation)}, or leave #${first.pr} to its holder.`;
};

export const unreadablePushRefusal = (book: LeaseBook, caller: { sessionId: string; stationId: string }, unreadable: { token: string; why: string }): string | null => {
	const theirs = book.leases.filter((lease) => lease.holder !== null && !isCaller(lease.holder, caller));
	if (theirs.length === 0) return null;
	return `Safety couldn't read \`${unreadable.token}\` (${unreadable.why}) in this push, and other sessions hold PR leases (${theirs.map((lease) => `#${lease.pr} on ${lease.branch}`).join(", ")}). Write the branch name out: git push [--force-with-lease=<branch>:<sha>] origin <sha-or-branch>:refs/heads/<branch>.`;
};

export type HeldElsewhere = { holder: Holder; verbs: readonly LeaseVerb[]; since: string };
export const heldElsewhereOf = (book: LeaseBook, station: string): Map<number, HeldElsewhere> =>
	new Map(book.leases.flatMap((lease) => (lease.holder === null || (lease.holder.kind === "station" && lease.holder.id === station) ? [] : [[lease.pr, { holder: lease.holder, verbs: lease.delegated, since: lease.since }] as const])));
