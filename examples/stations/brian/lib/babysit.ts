import type { StationIo } from "./station-io";
// babysit.ts — a Worker that opened a PR hands its session to the PRs
// station (tend.requests, SDK-08). Three kinds of request carry it, all to
// PRs:
//
//   babysit            the handoff, from the station the session is in. The
//                      source compacts and moves the session; PRs binds the
//                      watch and settles it; the source forgets it once
//                      answered.
//   babysitting        the watch, from PRs to itself, opened as PRs binds it.
//                      It stands while the session is on PRs' board and is
//                      settled when the session leaves; PRs then forgets it.
//   babysit-withdrawn  the source's word that a session it asked to hand
//                      over was archived, killed or deleted before PRs took
//                      it: PRs refuses that handoff and settles the word.
//
// Who asks is the daemon's stamp, never the input: a handoff counts only
// when the station that opened it is the source it names, a watch only when
// PRs opened it, a withdrawal only for a handoff its own sender opened.
// Anything else sent to PRs under these kinds — an agent's, another
// station's, one that will not decode — is refused on PRs' next pass. The
// protocol keys nothing by a name another sender could take first: the
// daemon mints every id.
//
// What stands pending is who babysits what, read in commit order: the first
// claim on a PR, and on a session, holds it; a later ask that would give
// either a second is told who holds it, and PRs refuses it. Every guard
// reads the daemon's list live, not the pass's props. Nothing stands longer
// than the handoff or the watch it records: a handoff whose session left for
// good before PRs took it is refused, through the owner's lifecycle hook
// (withdraw) or, for a session born on PRs' own board, by PRs when it is no
// longer there. Nothing is written after a move: the destination may own the
// session even when the move's reply was lost. A compaction pi refuses is
// reported, not a reason to keep the session.

import { clonesOwnedBy, takingOver, type HandedClone } from "./clone-transfer";
import { messageOf } from "./errors";
import { runChecked, type ManagedCommandHost } from "./managed-command";
import type { ManagedRepositories } from "./managed-workspaces";
import type { StationRequest } from "tend";

import { isRecord } from "./decode";
import { asRequest, carryAsked, type LegacyQueue } from "./legacy-requests";
import { requestsOf, settleOnce, type Held, type RequestPass } from "./request-pass";
import { createWorkerRoster, defaultRosterRoot, type RosterEntry, type WorkerRoster } from "./worker-roster";
import type { Settings } from "./prs-settings";

/** The session handed over, its checkout, and the clone it takes with it (ADR 2026-10-01, one owner per clone): none when it works in no clone of its own. */
export type Babysitter = { sessionId: string; slot: string; checkout: string; clones: HandedClone[] };
export type Handoff = Babysitter & { pr: number; source: string };
type Session = { id: string; alive: boolean; conversation?: { status: string } };
type Sessions = readonly Session[];

export const BABYSIT = "babysit";
export const BABYSITTING = "babysitting";
export const BABYSIT_WITHDRAWN = "babysit-withdrawn";
/** Every kind this protocol reads, as PRs' refuseUnread names them. */
export const BABYSIT_KINDS: readonly string[] = [BABYSIT, BABYSITTING, BABYSIT_WITHDRAWN];
const isPr = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";

const isHandedClone = (value: unknown): value is HandedClone =>
	isRecord(value) && ["namespace", "slot", "cwd", "repository", "branch"].every((key) => isWord(value[key]));

/** The clones a handoff carries; one written before handoffs carried them carries none, and the next handover pass settles it (clone-transfer.ts). */
const clonesIn = (item: Record<string, unknown>): HandedClone[] => {
	if (item.clones === undefined) return [];
	if (!Array.isArray(item.clones) || !item.clones.every(isHandedClone)) throw new Error("Invalid PR babysitting handoff.");
	return item.clones;
};

const decodeHandoff = (raw: unknown): Handoff => {
	if (typeof raw !== "object" || raw === null) throw new Error("Invalid PR babysitting handoff.");
	const item = raw as Record<string, unknown>;
	if (!isPr(item.pr) || !["sessionId", "slot", "checkout", "source"].every((key) => isWord(item[key]))) throw new Error("Invalid PR babysitting handoff.");
	return { sessionId: item.sessionId as string, slot: item.slot as string, checkout: item.checkout as string, clones: clonesIn(item), pr: item.pr as number, source: item.source as string };
};
const withHandoff = (request: StationRequest): Held<Handoff> => ({ ...request, input: decodeHandoff(request.input) }) as Held<Handoff>;
/** The requests this protocol reads, decoded; one that will not decode is nobody's to act on. */
const handoffsOf = (requests: readonly StationRequest[]): Held<Handoff>[] =>
	requests.flatMap((request) => { try { return [withHandoff(request)]; } catch { return []; } });

const openedBy = (request: Pick<StationRequest, "from">, stationId: string) => request.from.kind === "station" && request.from.stationId === stationId;
/** Whether the daemon's stamp vouches for a decoded request: a handoff opened by the source it names, a watch opened by PRs (`to`). */
const vouched = (request: Held<Handoff>, to: string) => openedBy(request, request.kind === BABYSIT ? request.input.source : to);
/** The handoffs and watches the stamp vouches for, in the order given; every other one is a stray. */
const claimsOf = (requests: readonly StationRequest[], to: string): Held<Handoff>[] =>
	handoffsOf(requests.filter((request) => request.kind === BABYSIT || request.kind === BABYSITTING)).filter((request) => vouched(request, to));

/** Who babysits what, in commit order: the first claim on a PR, and on a session, holds it; a later one that would give either a second loses. */
const standingOf = (claims: readonly Held<Handoff>[]) => {
	const sessionOnPr = new Map<number, string>();
	const prOfSession = new Map<string, number>();
	const holding: Held<Handoff>[] = [];
	const losing: { request: Held<Handoff>; refusal: string }[] = [];
	for (const request of claims) {
		const { pr, sessionId } = request.input;
		const holder = sessionOnPr.get(pr);
		const held = prOfSession.get(sessionId);
		if (holder !== undefined && holder !== sessionId) { losing.push({ request, refusal: `PR #${pr} already has another babysitting session.` }); continue; }
		if (held !== undefined && held !== pr) { losing.push({ request, refusal: `This session already babysits PR #${held}.` }); continue; }
		sessionOnPr.set(pr, sessionId);
		prOfSession.set(sessionId, pr);
		holding.push(request);
	}
	return { holding, losing };
};

const ACCEPTED = "Handoff saved. End your turn so Tend can compact this session and start watching; do not launch another worker or polling loop.";
const WATCHING = "This session is already babysitting the PR.";
const LEFT = "The session left before it was handed over.";
const answerOf = (request: Pick<Held<Handoff>, "kind" | "input">) => {
	const watching = request.kind === BABYSITTING;
	return { pr: request.input.pr, sessionId: request.input.sessionId, status: watching ? "watching" : "accepted", message: watching ? WATCHING : ACCEPTED };
};

/** Where the session stands this tick: on the roster or not, and whether this station is the one it left or the one it goes to. */
type Facts = { session: Session | null; isSource: boolean; isDestination: boolean };
const isIdle = (session: Session) => session.conversation?.status === "idle";

export type Advance = {
	/** The pass this runs in: its hand on the request verbs, its props. */
	pass: RequestPass;
	stationId: string; destination: string; sessions: Sessions;
	move(sessionId: string): Promise<void>; compact(sessionId: string): Promise<void>; revive(sessionId: string): Promise<void>;
	watch(item: Handoff): Promise<void>;
	/** PRs' old on-disk queue, carried over through the verb once (legacy-requests). */
	legacy?: LegacyQueue;
};

/** The handoff protocol over the requests addressed to `to` (the PRs station). */
export const createPrBabysitting = (to: string) => {
	let tail: Promise<unknown> = Promise.resolve();
	const serial = <T>(run: () => Promise<T>): Promise<T> => {
		const next = tail.then(run, run); tail = next.catch(() => {}); return next;
	};
	/** Every handoff and watch the daemon holds pending for PRs now, vouched for by its stamp, in commit order. */
	const pendingClaims = async (pass: RequestPass): Promise<Held<Handoff>[]> => {
		const { requests } = await pass.tend.requests.list({ stationId: to });
		return claimsOf(requests.filter((request) => request.to === to && request.outcome.state === "pending"), to);
	};
	/** What stands on this PR, once it is this session's to stand on — the watch before the handoff that led to it. */
	const heldBy = (holding: readonly Held<Handoff>[], pr: number, sessionId: string): Held<Handoff> | null => {
		const onPr = holding.filter((request) => request.input.pr === pr);
		if (onPr.some((request) => request.input.sessionId !== sessionId)) throw new Error("This PR already has another babysitting session.");
		if (holding.some((request) => request.input.sessionId === sessionId && request.input.pr !== pr)) throw new Error("This session already babysits another PR.");
		return onPr.find((request) => request.kind === BABYSITTING) ?? onPr[0] ?? null;
	};
	const holdingNow = async (pass: RequestPass) => standingOf(await pendingClaims(pass)).holding;

	type Step = { input: Advance; report: (error: string) => void; holding: readonly Held<Handoff>[] };
	type Act = (item: Held<Handoff>, step: Step) => Promise<void>;
	const leaveBe: Act = async () => {};
	const revive: Act = (item, { input }) => input.revive(item.input.sessionId);
	const move: Act = (item, { input }) => input.move(item.input.sessionId);
	const refuseLeft: Act = async (item, { input }) => { await settleOnce(input.pass.tend.requests, item.id, { refusal: LEFT }); };
	/* The watch is bound, then recorded as standing, then the handoff is answered: a pass that stops between any two finds the next step still to do. */
	const adopt: Act = async (item, { input, holding }) => {
		await input.watch(item.input);
		const standing = holding.some((request) => request.kind === BABYSITTING && request.input.pr === item.input.pr && request.input.sessionId === item.input.sessionId);
		if (!standing) await input.pass.tend.requests.open({ to, kind: BABYSITTING, input: item.input });
		await settleOnce(input.pass.tend.requests, item.id, { result: { sessionId: item.input.sessionId } });
	};
	const compactThen = (next: Act): Act => async (item, step) => {
		try { await step.input.compact(item.input.sessionId); } catch (error) { step.report(`The session goes on uncompacted: ${messageOf(error)}`); }
		await next(item, step);
	};
	/** What this tick does with a handoff, read top-down; the last entry always holds. */
	const STEPS: readonly { holds: (facts: Facts) => boolean; act: Act }[] = [
		/* Born on PRs' board and no longer on it: nothing will ever move it here. */
		{ holds: ({ session, isSource, isDestination }) => session === null && isSource && isDestination, act: refuseLeft },
		{ holds: ({ session, isSource, isDestination }) => session === null || !(isSource || isDestination), act: leaveBe },
		{ holds: ({ session }) => session !== null && !session.alive, act: revive },
		{ holds: ({ session }) => session !== null && !isIdle(session), act: leaveBe },
		{ holds: ({ isDestination }) => !isDestination, act: compactThen(move) },
		{ holds: ({ isSource }) => isSource, act: compactThen(adopt) },
		{ holds: () => true, act: adopt },
	];
	const actOn = (facts: Facts): Act => (STEPS.find((entry) => entry.holds(facts)) ?? STEPS[STEPS.length - 1]!).act;

	/* The old queue (SDK-08 carry-over): a handoff still waiting is re-opened
	   by the station that asked it; one the old queue settled is a watch that
	   stands while its session is on PRs' board, so PRs records it as one
	   unless a claim on its PR or its session already stands; the rest were
	   spent. */
	const carryOver = async (input: Advance, legacy: LegacyQueue, isDestination: boolean): Promise<void> => {
		const { refusal } = await carryAsked(input.pass, legacy, [BABYSIT], { answered: false });
		if (refusal !== null) throw new Error(refusal);
		if (!isDestination) return;
		let holding: Held<Handoff>[] | null = null;
		for (const file of legacy.list()) {
			if (file.kind !== BABYSIT || file.outcome.state === "pending") continue;
			const [handoff] = handoffsOf([asRequest(file)]);
			if (handoff !== undefined && file.outcome.state === "settled" && input.sessions.some((session) => session.id === handoff.input.sessionId)) {
				holding ??= await holdingNow(input.pass);
				const claimed = holding.some((request) => request.input.pr === handoff.input.pr || request.input.sessionId === handoff.input.sessionId);
				if (!claimed) {
					await input.pass.tend.requests.open({ to, kind: BABYSITTING, input: handoff.input });
					holding.push({ ...handoff, kind: BABYSITTING });
				}
			}
			legacy.remove(file.id);
		}
	};

	/** PRs' part before any handoff is worked: withdrawals answered, and what the stamp does not vouch for, or what loses its PR or its session, refused. Answers the ids it refused. */
	const refuseWhatIsNotOurs = async (input: Advance, losing: readonly { request: Held<Handoff>; refusal: string }[], report: (pr: number, error: string) => void): Promise<Set<string>> => {
		const refused = new Set<string>();
		const waiting = input.pass.ctx.requests;
		const refuse = async (request: StationRequest, refusal: string, pr: number) => {
			try { await input.pass.tend.requests.settle({ id: request.id, refusal }); refused.add(request.id); } catch (error) { report(pr, messageOf(error)); }
		};
		for (const word of waiting.filter((request) => request.kind === BABYSIT_WITHDRAWN)) {
			const target = isRecord(word.input) && isWord(word.input.handoff) ? word.input.handoff : null;
			const handoff = waiting.find((request) => request.id === target && request.kind === BABYSIT && !refused.has(request.id));
			const withdrawn = handoff !== undefined && openedBy(handoff, word.from.kind === "station" ? word.from.stationId : "");
			if (withdrawn) await refuse(handoff, LEFT, handoffsOf([handoff])[0]?.input.pr ?? 0);
			try { await input.pass.tend.requests.settle({ id: word.id, result: { withdrawn } }); } catch (error) { report(0, messageOf(error)); }
		}
		for (const request of waiting.filter((candidate) => (candidate.kind === BABYSIT || candidate.kind === BABYSITTING) && !refused.has(candidate.id))) {
			const [decoded] = handoffsOf([request]);
			if (decoded === undefined) await refuse(request, `Pull Requests cannot read this ${request.kind} request.`, 0);
			else if (!vouched(decoded, to)) {
				await refuse(request, request.kind === BABYSIT
					? `A babysit handoff is opened by the station its session leaves (${decoded.input.source}), not by its sender.`
					: "A babysitting watch is opened by Pull Requests itself.", decoded.input.pr);
			}
		}
		for (const { request, refusal } of losing) {
			if (request.kind === BABYSIT && !refused.has(request.id) && waiting.some((candidate) => candidate.id === request.id)) await refuse(request, refusal, request.input.pr);
		}
		return refused;
	};

	return {
		request: async (input: { pass: RequestPass; pr: number; sessionId: string; source: string; prepare(): Promise<Babysitter> }) => {
			if (!isPr(input.pr)) throw new Error("Supply a positive PR number.");
			const held = heldBy(await holdingNow(input.pass), input.pr, input.sessionId);
			if (held !== null) return answerOf(held);
			const worker = await input.prepare();
			if (worker.sessionId !== input.sessionId) throw new Error("The babysitter must be the calling session.");
			/* Preparing reads GitHub and the checkout; another ask may have landed meanwhile. */
			const since = heldBy(await holdingNow(input.pass), input.pr, input.sessionId);
			if (since !== null) return answerOf(since);
			const handoff: Handoff = { ...worker, pr: input.pr, source: input.source };
			const { id } = await input.pass.tend.requests.open({ to, kind: BABYSIT, input: handoff });
			/* Two asks may pass the checks at once; the one the daemon committed first holds the PR, and PRs refuses the other. */
			const after = await holdingNow(input.pass);
			if (after.some((request) => request.id === id)) return answerOf({ kind: BABYSIT, input: handoff });
			const holder = heldBy(after, input.pr, input.sessionId);
			if (holder !== null) return answerOf(holder);
			throw new Error("The handoff was answered before it could be read back; ask again.");
		},
		/** The session has left for good (the lifecycle owner's remove hook): a handoff for it waiting on this station is refused, and one this station asked of PRs is withdrawn. */
		withdraw: async (pass: RequestPass, sessionId: string): Promise<void> => {
			const forSession = (requests: readonly StationRequest[]) => claimsOf(requests, to)
				.filter((request) => request.kind === BABYSIT && request.to === to && request.outcome.state === "pending" && request.input.sessionId === sessionId);
			if (pass.ctx.id === to) {
				for (const handoff of forSession(pass.ctx.requests)) await settleOnce(pass.tend.requests, handoff.id, { refusal: LEFT });
				return;
			}
			for (const handoff of forSession(pass.ctx.asked)) await pass.tend.requests.open({ to, kind: BABYSIT_WITHDRAWN, input: { handoff: handoff.id } });
		},
		advance: (input: Advance) => serial(async () => {
			const errors: { pr: number; error: string }[] = [];
			const report = (pr: number, error: string) => { errors.push({ pr, error }); };
			const isDestination = input.stationId === input.destination;
			if (input.legacy !== undefined) {
				try { await carryOver(input, input.legacy, isDestination); } catch (error) { report(0, messageOf(error)); }
			}
			/* The sender's part: an answered handoff, watch or withdrawal is spent, and a refusal is said once as it goes. */
			for (const spent of input.pass.ctx.asked.filter((request) => request.to === to && BABYSIT_KINDS.includes(request.kind) && request.outcome.state !== "pending")) {
				const pr = handoffsOf([spent])[0]?.input.pr ?? 0;
				if (spent.outcome.state === "refused") report(pr, spent.outcome.refusal);
				try { await input.pass.tend.requests.forget({ id: spent.id }); } catch (error) { report(pr, messageOf(error)); }
			}
			const asked = requestsOf(input.pass, to, BABYSIT).filter((request) => request.outcome.state === "pending");
			/* The source reads the daemon's list only while it has a handoff in flight. */
			if (!isDestination && asked.length === 0) return errors;
			const { holding, losing } = standingOf(await pendingClaims(input.pass));
			const refused = isDestination ? await refuseWhatIsNotOurs(input, losing, report) : new Set<string>();
			const holds = new Set(holding.map((request) => request.id));
			const mine = handoffsOf(asked).filter((request) => holds.has(request.id) && !refused.has(request.id));
			for (const item of mine) {
				const session = input.sessions.find((candidate) => candidate.id === item.input.sessionId) ?? null;
				const facts: Facts = { session, isSource: input.stationId === item.input.source, isDestination };
				const step: Step = { input, holding, report: (error) => report(item.input.pr, error) };
				try { await actOn(facts)(item, step); } catch (error) { step.report(messageOf(error)); }
			}
			/* PRs' part: a watch ends when its session leaves PRs' board — archived, killed or moved away. */
			if (isDestination) {
				for (const watch of claimsOf(input.pass.ctx.requests.filter((request) => request.kind === BABYSITTING && !refused.has(request.id)), to)) {
					if (input.sessions.some((session) => session.id === watch.input.sessionId)) continue;
					try { await input.pass.tend.requests.settle({ id: watch.id, result: { ended: true } }); } catch (error) { report(watch.input.pr, messageOf(error)); }
				}
			}
			return errors;
		}),
	};
};

type Station = { sessions: readonly { id: string }[] };
/** Who stands where: this station's id, and the PRs station's — where the handoff goes. */
export type Stations = { me: string; prs: string };

/** The handed-over session joins the PRs roster, so the store's roster read sees it, and its record takes over the clone the session brought (ADR 2026-10-01, one owner per clone). */
export const registerBabysitter = (roster: WorkerRoster, item: Handoff) =>
	roster.mutate((entries) => {
		const existing = entries.find((entry) => entry.sessionId === item.sessionId);
		if (existing !== undefined) return { entries, result: undefined };
		const arriving: RosterEntry = {
			slot: item.slot, sessionId: item.sessionId, role: "frontline", supervisor: null, root: item.slot,
			origin: { kind: "station", stationId: "prs", goal: `Babysit PR #${item.pr}` },
			goal: `Babysit PR #${item.pr}`, workspace: { mode: "shared", cwd: item.checkout },
		};
		return { entries: [...entries, item.clones.reduce(takingOver, arriving)], result: undefined };
	});

/** The calling Worker's checkout, that it stands on this PR's head branch, and the clone it takes along. */
const babysitterOf = async (tend: ManagedCommandHost, sessionId: string, headRefName: string, source: string, catalog: ManagedRepositories, cloneNamespace: string, environment: Readonly<Record<string, string | undefined>>, commands: StationIo["commands"]): Promise<Babysitter> => {
	const roots = [defaultRosterRoot(environment, source), defaultRosterRoot(environment, "prs")];
	const entries = (await Promise.all(roots.map((root) => createWorkerRoster({ root, catalog }).entries()))).flat();
	const entry = entries.find((candidate) => candidate.sessionId === sessionId && candidate.archived !== true);
	if (entry?.workspace === undefined || !("cwd" in entry.workspace)) throw new Error("Babysitting requires a recorded Worker checkout for the calling session.");
	const checkout = entry.workspace.cwd;
	const runner = commands(tend);
	const branch = (await runChecked(runner, ["git", "-C", checkout, "branch", "--show-current"])).trim();
	if (branch !== headRefName) throw new Error("The calling Worker's checkout must be on this PR's head branch.");
	return { sessionId, slot: entry.slot, checkout, clones: clonesOwnedBy(entry, cloneNamespace) };
};

/** The handoff as one station works it: a Worker's request to PRs, and this station's part of every pass — the source compacts and moves, PRs binds the watch. */
export const babysittingOf = (settings: Settings, stations: Stations, catalog: ManagedRepositories, cloneNamespace: string, environment: Readonly<Record<string, string | undefined>>, commands: StationIo["commands"]) => {
	const handoff = createPrBabysitting(stations.prs);
	let lastReported = new Map<number, string>();
	return {
		request: (tend: ManagedCommandHost & RequestPass["tend"], ctx: Station & RequestPass["ctx"], prNumber: number, babysitter: string) => {
			if (!ctx.sessions.some((session) => session.id === babysitter)) throw new Error("The babysitting session must belong to this station.");
			return handoff.request({
				pass: { tend, ctx }, pr: prNumber, sessionId: babysitter, source: stations.me,
				prepare: async () => {
					const runner = commands(tend, stations.me === stations.prs ? {} : { githubRequests: { to: stations.prs } });
					const parsed = JSON.parse(await runChecked(runner, ["gh", "pr", "view", String(prNumber), "--repo", `${settings.owner}/${settings.repo}`, "--json", "number,headRefName,author,state"])) as { number: number; headRefName: string; author: { login: string }; state: string };
					if (parsed.author.login.toLowerCase() !== settings.me.toLowerCase()) throw new Error("Babysit is only available for your authored PRs.");
					if (parsed.state !== "OPEN") throw new Error(`Pull request #${prNumber} is ${parsed.state.toLowerCase()}.`);
					return babysitterOf(tend, babysitter, parsed.headRefName, stations.me, catalog, cloneNamespace, environment, commands);
				},
			});
		},
		/** The lifecycle owner's remove hook: a session that leaves for good lets go of the PR it was being handed over for. */
		withdraw: (pass: RequestPass, sessionId: string) => handoff.withdraw(pass, sessionId),
		advance: async (input: Omit<Advance, "stationId" | "destination">) => {
			const reported = await handoff.advance({ ...input, stationId: stations.me, destination: stations.prs });
			const standing = new Map(reported.map((item) => [item.pr, item.error]));
			for (const [pr, error] of standing) if (lastReported.get(pr) !== error) console.error(`[${stations.me}] babysit #${pr}: ${error}`);
			lastReported = standing;
		},
	};
};
