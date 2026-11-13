import type { StationIo } from "./station-io";

import { clonesOwnedBy, frontlineIn, takingOver, type HandedClone } from "./clone-transfer";
import { messageOf } from "./errors";
import { shellCommandRefusal } from "./shell-command-text";
import { currentBranch } from "./git-branch";
import { runChecked, type ManagedCommandHost } from "./managed-command";
import type { ManagedRepositories } from "./managed-workspaces";
import { managedDefaultBranch } from "./managed-repositories";
import type { StationRequest } from "tend";

import { isRecord } from "./decode";
import { asRequest, carryAsked, type LegacyQueue } from "./legacy-requests";
import { requestsOf, settleOnce, type Held, type RequestPass } from "./request-pass";
import { createForeignRoster, createWorkerRoster, defaultRosterRoot, type RosterUpkeep, type WorkerRoster } from "./worker-roster";
import type { Settings } from "./prs-settings";

export type Babysitter = { sessionId: string; slot: string; checkout: string; clones: HandedClone[] };
/** What a Worker handing its PR back says: Fixers posts `summary` and sets the PR's description to `body` when it adopts the session. */
export type HandbackWords = { summary: string | null; body: string | null };
export const NO_HANDBACK: HandbackWords = { summary: null, body: null };
export type Handoff = Babysitter & HandbackWords & { pr: number; source: string };
type Session = { id: string; alive: boolean; conversation?: { status: string } };
type Sessions = readonly Session[];

export const BABYSIT = "babysit";
export const BABYSITTING = "babysitting";
export const BABYSIT_WITHDRAWN = "babysit-withdrawn";
export const BABYSIT_KINDS: readonly string[] = [BABYSIT, BABYSITTING, BABYSIT_WITHDRAWN];
export const ADOPT_TRIES = 5;
const unexpandedBody = (words: HandbackWords): string | null => (words.body === null ? null : shellCommandRefusal("The handoff's body", words.body));
const isPr = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";

const isHandedClone = (value: unknown): value is HandedClone =>
	isRecord(value) && ["namespace", "slot", "cwd", "repository", "branch"].every((key) => isWord(value[key]));

const clonesIn = (item: Record<string, unknown>): HandedClone[] => {
	if (item.clones === undefined) return [];
	if (!Array.isArray(item.clones) || !item.clones.every(isHandedClone)) throw new Error("Invalid PR babysitting handoff.");
	return item.clones;
};

const wordsIn = (value: unknown): string | null => {
	if (value === undefined || value === null) return null;
	if (typeof value !== "string") throw new Error("Invalid PR babysitting handoff.");
	return value;
};

const decodeHandoff = (raw: unknown): Handoff => {
	if (typeof raw !== "object" || raw === null) throw new Error("Invalid PR babysitting handoff.");
	const item = raw as Record<string, unknown>;
	if (!isPr(item.pr) || !["sessionId", "slot", "checkout", "source"].every((key) => isWord(item[key]))) throw new Error("Invalid PR babysitting handoff.");
	return { sessionId: item.sessionId as string, slot: item.slot as string, checkout: item.checkout as string, clones: clonesIn(item), pr: item.pr as number, source: item.source as string, summary: wordsIn(item.summary), body: wordsIn(item.body) };
};
const withHandoff = (request: StationRequest): Held<Handoff> => ({ ...request, input: decodeHandoff(request.input) }) as Held<Handoff>;
const handoffsOf = (requests: readonly StationRequest[]): Held<Handoff>[] =>
	requests.flatMap((request) => { try { return [withHandoff(request)]; } catch { return []; } });

const openedBy = (request: Pick<StationRequest, "from">, stationId: string) => request.from.kind === "station" && request.from.stationId === stationId;
const vouched = (request: Held<Handoff>, to: string) => openedBy(request, request.kind === BABYSIT ? request.input.source : to);
const claimsOf = (requests: readonly StationRequest[], to: string): Held<Handoff>[] =>
	handoffsOf(requests.filter((request) => request.kind === BABYSIT || request.kind === BABYSITTING)).filter((request) => vouched(request, to));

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

type Facts = { session: Session | null; isSource: boolean; isDestination: boolean };
const isIdle = (session: Session) => session.conversation?.status === "idle";

export type Advance = {
	pass: RequestPass;
	stationId: string; destination: string; sessions: Sessions;
	move(sessionId: string): Promise<void>; compact(sessionId: string): Promise<void>; revive(sessionId: string): Promise<void>;
	watch(item: Handoff, requestId: string): Promise<void>;
	legacy?: LegacyQueue;
};

export const createPrBabysitting = (to: string, failures: Map<string, number>) => {
	let tail: Promise<unknown> = Promise.resolve();
	const serial = <T>(run: () => Promise<T>): Promise<T> => {
		const next = tail.then(run, run); tail = next.catch(() => {}); return next;
	};
	const pendingClaims = async (pass: RequestPass): Promise<Held<Handoff>[]> => {
		const { requests } = await pass.tend.requests.list({ stationId: to });
		return claimsOf(requests.filter((request) => request.to === to && request.outcome.state === "pending"), to);
	};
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
	const waitForTurn: Act = async (item, { report }) => { report("its turn has not ended") };
	const revive: Act = (item, { input }) => input.revive(item.input.sessionId);
	const move: Act = (item, { input }) => input.move(item.input.sessionId);
	const refuseLeft: Act = async (item, { input }) => { await settleOnce(input.pass.tend.requests, item.id, { refusal: LEFT }); };
	const takeIn: Act = async (item, { input, holding }) => {
		await input.watch(item.input, item.id);
		const standing = holding.some((request) => request.kind === BABYSITTING && request.input.pr === item.input.pr && request.input.sessionId === item.input.sessionId);
		if (!standing) await input.pass.tend.requests.open({ to, kind: BABYSITTING, input: item.input });
		await settleOnce(input.pass.tend.requests, item.id, { result: { sessionId: item.input.sessionId } });
	};
	const adopt: Act = async (item, step) => {
		try {
			await takeIn(item, step);
			failures.delete(item.id);
		} catch (error) {
			const tries = (failures.get(item.id) ?? 0) + 1;
			if (tries < ADOPT_TRIES) { failures.set(item.id, tries); throw error; }
			failures.delete(item.id);
			await settleOnce(step.input.pass.tend.requests, item.id, { refusal: `Fixers could not take the session in after ${ADOPT_TRIES} tries: ${messageOf(error)}` });
			throw error;
		}
	};
	const compactThen = (next: Act): Act => async (item, step) => {
		try { await step.input.compact(item.input.sessionId); } catch (error) { step.report(`The session goes on uncompacted: ${messageOf(error)}`); }
		await next(item, step);
	};
	const STEPS: readonly { holds: (facts: Facts) => boolean; act: Act }[] = [
		{ holds: ({ session, isSource, isDestination }) => session === null && isSource && isDestination, act: refuseLeft },
		{ holds: ({ session, isSource, isDestination }) => session === null || !(isSource || isDestination), act: leaveBe },
		{ holds: ({ session }) => session !== null && !session.alive, act: revive },
		{ holds: ({ session }) => session !== null && !isIdle(session), act: waitForTurn },
		{ holds: ({ isDestination }) => !isDestination, act: compactThen(move) },
		{ holds: ({ isSource }) => isSource, act: compactThen(adopt) },
		{ holds: () => true, act: adopt },
	];
	const actOn = (facts: Facts): Act => (STEPS.find((entry) => entry.holds(facts)) ?? STEPS[STEPS.length - 1]!).act;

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
			const unexpanded = decoded === undefined || request.kind !== BABYSIT ? null : unexpandedBody(decoded.input);
			if (decoded === undefined) await refuse(request, `Fixers cannot read this ${request.kind} request.`, 0);
			else if (unexpanded !== null) await refuse(request, unexpanded, decoded.input.pr);
			else if (!vouched(decoded, to)) {
				await refuse(request, request.kind === BABYSIT
					? `A babysit handoff is opened by the station its session leaves (${decoded.input.source}), not by its sender.`
					: "A babysitting watch is opened by Fixers itself.", decoded.input.pr);
			}
		}
		for (const { request, refusal } of losing) {
			if (request.kind === BABYSIT && !refused.has(request.id) && waiting.some((candidate) => candidate.id === request.id)) await refuse(request, refusal, request.input.pr);
		}
		return refused;
	};

	return {
		request: async (input: { pass: RequestPass; pr: number; sessionId: string; source: string; words: HandbackWords; prepare(): Promise<Babysitter> }) => {
			if (!isPr(input.pr)) throw new Error("Supply a positive PR number.");
			const unexpanded = unexpandedBody(input.words);
			if (unexpanded !== null) throw new Error(unexpanded);
			const held = heldBy(await holdingNow(input.pass), input.pr, input.sessionId);
			if (held !== null) return answerOf(held);
			const worker = await input.prepare();
			if (worker.sessionId !== input.sessionId) throw new Error("The babysitter must be the calling session.");
			const since = heldBy(await holdingNow(input.pass), input.pr, input.sessionId);
			if (since !== null) return answerOf(since);
			const handoff: Handoff = { ...worker, ...input.words, pr: input.pr, source: input.source };
			const { id } = await input.pass.tend.requests.open({ to, kind: BABYSIT, input: handoff });
			const after = await holdingNow(input.pass);
			if (after.some((request) => request.id === id)) return answerOf({ kind: BABYSIT, input: handoff });
			const holder = heldBy(after, input.pr, input.sessionId);
			if (holder !== null) return answerOf(holder);
			throw new Error("The handoff was answered before it could be read back; ask again.");
		},
		withdraw: async (pass: RequestPass, sessionId: string): Promise<void> => {
			const forSession = (requests: readonly StationRequest[]) => claimsOf(requests, to)
				.filter((request) => request.kind === BABYSIT && request.to === to && request.outcome.state === "pending" && request.input.sessionId === sessionId);
			if (pass.ctx.id === to) {
				for (const handoff of forSession(pass.ctx.requests)) await settleOnce(pass.tend.requests, handoff.id, { refusal: LEFT });
				return;
			}
			for (const handoff of forSession(pass.ctx.asked)) await pass.tend.requests.open({ to, kind: BABYSIT_WITHDRAWN, input: { handoff: handoff.id } });
		},
		handedOver: (requests: readonly StationRequest[], sessionId: string): Handoff | null =>
			standingOf(claimsOf(requests.filter((request) => request.to === to && request.outcome.state === "pending"), to)).holding
				.find((request) => request.input.sessionId === sessionId)?.input ?? null,
		standing: (pass: RequestPass, sessions: Sessions): Handoff[] =>
			claimsOf(pass.ctx.requests.filter((request) => request.kind === BABYSITTING && request.outcome.state === "pending"), to)
				.map((watch) => watch.input)
				.filter((item) => sessions.some((session) => session.id === item.sessionId)),
		advance: (input: Advance) => serial(async () => {
			const errors: { pr: number; error: string }[] = [];
			const report = (pr: number, error: string) => { errors.push({ pr, error }); };
			const isDestination = input.stationId === input.destination;
			if (input.legacy !== undefined) {
				try { await carryOver(input, input.legacy, isDestination); } catch (error) { report(0, messageOf(error)); }
			}
			for (const spent of input.pass.ctx.asked.filter((request) => request.to === to && BABYSIT_KINDS.includes(request.kind) && request.outcome.state !== "pending")) {
				const pr = handoffsOf([spent])[0]?.input.pr ?? 0;
				if (spent.outcome.state === "refused") report(pr, spent.outcome.refusal);
				try { await input.pass.tend.requests.forget({ id: spent.id }); } catch (error) { report(pr, messageOf(error)); }
			}
			const asked = requestsOf(input.pass, to, BABYSIT).filter((request) => request.outcome.state === "pending");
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
export type Stations = { me: string; prs: string };

export const registerBabysitter = (roster: WorkerRoster, item: Omit<Handoff, keyof HandbackWords>, stationId: string) =>
	roster.mutate((entries) => {
		const existing = entries.find((entry) => entry.sessionId === item.sessionId);
		if (existing !== undefined) return { entries, result: undefined };
		const arriving = frontlineIn({ slot: item.slot, sessionId: item.sessionId, origin: { kind: "station", stationId, goal: `Babysit PR #${item.pr}` }, goal: `Babysit PR #${item.pr}`, cwd: item.checkout });
		return { entries: [...entries, item.clones.reduce(takingOver, arriving)], result: undefined };
	});

const recordedCheckout = async (sessionId: string, source: string, catalog: ManagedRepositories, environment: Readonly<Record<string, string | undefined>>, upkeep: RosterUpkeep) => {
	const own = createWorkerRoster({ root: defaultRosterRoot(environment, source), catalog, upkeep });
	const prs = source === "fixers" ? own : createForeignRoster({ root: defaultRosterRoot(environment, "fixers"), catalog, warn: upkeep.warn });
	const entries = (await Promise.all([own, prs].map((roster) => roster.entries()))).flat();
	const entry = entries.find((candidate) => candidate.sessionId === sessionId && candidate.archived !== true);
	if (entry?.workspace === undefined || !("cwd" in entry.workspace)) throw new Error("Babysitting requires a recorded Worker checkout for the calling session.");
	return { entry, checkout: entry.workspace.cwd };
};

const babysitterOf = async (tend: ManagedCommandHost, sessionId: string, headRefName: string, source: string, catalog: ManagedRepositories, cloneNamespace: string, environment: Readonly<Record<string, string | undefined>>, commands: StationIo["commands"], upkeep: RosterUpkeep): Promise<Babysitter> => {
	const { entry, checkout } = await recordedCheckout(sessionId, source, catalog, environment, upkeep);
	const runner = commands(tend);
	if ((await currentBranch(runner, checkout)) !== headRefName) throw new Error("The calling Worker's checkout must be on this PR's head branch.");
	return { sessionId, slot: entry.slot, checkout, clones: clonesOwnedBy(entry, cloneNamespace) };
};

export const reasonsBySession = (reported: readonly { pr: number; error: string }[], requests: readonly StationRequest[]): Map<string, string> =>
	new Map(reported.flatMap(({ pr, error }) => {
		const sessionId = handoffsOf(requests).find((request) => request.input.pr === pr)?.input.sessionId;
		return sessionId === undefined ? [] : [[sessionId, `waiting for Fixers: ${error}`] as const];
	}));

const loginOf = (account: unknown): string | null => (isRecord(account) && typeof account.login === "string" ? account.login.toLowerCase() : null);

const ownPrOf = (settings: Settings) => (item: unknown): number[] => {
	if (!isRecord(item) || !isPr(item.number)) return [];
	const isMine = loginOf(item.author) === settings.me.toLowerCase() && loginOf(item.headRepositoryOwner) === settings.owner.toLowerCase();
	return isMine ? [item.number] : [];
};

export const babysittingOf = (settings: Settings, stations: Stations, catalog: ManagedRepositories, cloneNamespace: string, environment: Readonly<Record<string, string | undefined>>, commands: StationIo["commands"], upkeep: RosterUpkeep) => {
	const handoff = createPrBabysitting(stations.prs, new Map());
	let lastReported = new Map<number, string>();
	return {
		request: (tend: ManagedCommandHost & RequestPass["tend"], ctx: Station & RequestPass["ctx"], prNumber: number, babysitter: string, words: HandbackWords) => {
			if (!ctx.sessions.some((session) => session.id === babysitter)) throw new Error("The babysitting session must belong to this station.");
			return handoff.request({
				pass: { tend, ctx }, pr: prNumber, sessionId: babysitter, source: stations.me, words,
				prepare: async () => {
					const runner = commands(tend, stations.me === stations.prs ? {} : { githubRequests: { to: stations.prs } });
					const parsed = JSON.parse(await runChecked(runner, ["gh", "pr", "view", String(prNumber), "--repo", `${settings.owner}/${settings.repo}`, "--json", "number,headRefName,author,state"])) as { number: number; headRefName: string; author: { login: string }; state: string };
					if (parsed.author.login.toLowerCase() !== settings.me.toLowerCase()) throw new Error("Babysit is only available for your authored PRs.");
					if (parsed.state !== "OPEN") throw new Error(`Pull request #${prNumber} is ${parsed.state.toLowerCase()}.`);
					return babysitterOf(tend, babysitter, parsed.headRefName, stations.me, catalog, cloneNamespace, environment, commands, upkeep);
				},
			});
		},
		openPrOf: async (tend: ManagedCommandHost, sessionId: string): Promise<number | null> => {
			const { checkout } = await recordedCheckout(sessionId, stations.me, catalog, environment, upkeep);
			const runner = commands(tend, stations.me === stations.prs ? {} : { githubRequests: { to: stations.prs } });
			const branch = await currentBranch(runner, checkout);
			if (branch === null || settings.workspaceRepo === "" || branch === managedDefaultBranch(settings.workspaceRepo, catalog)) return null;
			const listed = JSON.parse(await runChecked(runner, ["gh", "pr", "list", "--repo", `${settings.owner}/${settings.repo}`, "--head", branch, "--state", "open", "--json", "number,author,headRepositoryOwner"])) as unknown[];
			return listed.flatMap(ownPrOf(settings))[0] ?? null;
		},
		withdraw: (pass: RequestPass, sessionId: string) => handoff.withdraw(pass, sessionId),
		handedOver: (requests: readonly StationRequest[], sessionId: string) => handoff.handedOver(requests, sessionId),
		standing: (pass: RequestPass, sessions: Sessions) => handoff.standing(pass, sessions),
		advance: async (input: Omit<Advance, "stationId" | "destination">) => {
			const reported = await handoff.advance({ ...input, stationId: stations.me, destination: stations.prs });
			const standing = new Map(reported.map((item) => [item.pr, item.error]));
			for (const [pr, error] of standing) if (lastReported.get(pr) !== error) console.error(`[${stations.me}] babysit #${pr}: ${error}`);
			lastReported = standing;
			return reasonsBySession(reported, [...input.pass.ctx.asked, ...input.pass.ctx.requests]);
		},
	};
};
