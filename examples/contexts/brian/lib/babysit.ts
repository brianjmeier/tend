// babysit.ts — a Worker that opened a PR hands its session to the PRs
// context: one `babysit` request to PRs (tend.requests, SDK-08). The source
// context compacts and moves the session; only the destination binds the
// watch and settles the request. Nothing is written after a move: the
// destination may own the session even when the move's reply was lost. A
// compaction pi refuses is reported, not a reason to keep the session.

import { messageOf } from "./errors";
import { createManagedCommandRunner, runChecked, type ManagedCommandHost } from "./managed-command";
import type { ManagedRepositories } from "./managed-workspaces";
import type { ContextRequest } from "tend";

import { requestsOf, type Held, type RequestPass } from "./request-pass";
import { createWorkerRoster, defaultRosterRoot, type WorkerRoster } from "./worker-roster";
import type { Settings } from "./prs-settings";

export type Babysitter = { sessionId: string; slot: string; checkout: string; checkoutOwner?: "workers" };
export type Handoff = Babysitter & { pr: number; source: string };
type Session = { id: string; alive: boolean; conversation?: { status: string } };
type Sessions = readonly Session[];

const BABYSIT = "babysit";
const idOf = (pr: number) => `babysit-${pr}`;
const isPr = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";

const decodeHandoff = (raw: unknown): Handoff => {
	if (typeof raw !== "object" || raw === null) throw new Error("Invalid PR babysitting handoff.");
	const item = raw as Record<string, unknown>;
	if (!isPr(item.pr) || !["sessionId", "slot", "checkout", "source"].every((key) => isWord(item[key])) ||
		!(item.checkoutOwner === undefined || item.checkoutOwner === "workers")) throw new Error("Invalid PR babysitting handoff.");
	return item as Handoff;
};
const withHandoff = (request: ContextRequest): Held<Handoff> => ({ ...request, input: decodeHandoff(request.input) }) as Held<Handoff>;

const ACCEPTED = "Handoff saved. End your turn so Tend can compact this session and start watching; do not launch another worker or polling loop.";
const WATCHING = "This session is already babysitting the PR.";
const answerOf = (request: Pick<Held<Handoff>, "input" | "outcome">) => {
	const watching = request.outcome.state !== "pending";
	return { pr: request.input.pr, sessionId: request.input.sessionId, status: watching ? "watching" : "accepted", message: watching ? WATCHING : ACCEPTED };
};

/** Where the session stands this tick: on the roster or not, and whether this context is the one it left or the one it goes to. */
type Facts = { session: Session | null; isSource: boolean; isDestination: boolean };
const isIdle = (session: Session) => session.conversation?.status === "idle";

export type Advance = {
	/** The pass this runs in: its hand on the request verbs, its props. */
	pass: RequestPass;
	contextId: string; destination: string; sessions: Sessions;
	move(sessionId: string): Promise<void>; compact(sessionId: string): Promise<void>; revive(sessionId: string): Promise<void>;
	watch(item: Handoff): Promise<void>;
};

/** The handoff protocol over the requests addressed to `to` (the PRs context). */
export const createPrBabysitting = (to: string) => {
	let tail: Promise<unknown> = Promise.resolve();
	const serial = <T>(run: () => Promise<T>): Promise<T> => {
		const next = tail.then(run, run); tail = next.catch(() => {}); return next;
	};
	/** Every babysit request this pass sees, answered or not. */
	const standing = (pass: RequestPass): Held<Handoff>[] => requestsOf(pass, to, BABYSIT).map(withHandoff);
	const heldFor = (pass: RequestPass, pr: number): Held<Handoff> | null => standing(pass).find((request) => request.id === idOf(pr)) ?? null;
	const babysitsAnotherPr = (pass: RequestPass, pr: number, sessionId: string) => standing(pass).some((held) => held.input.sessionId === sessionId && held.input.pr !== pr);
	/** The request standing on this PR, once it is this session's to stand on. */
	const heldBy = (pass: RequestPass, pr: number, sessionId: string): Held<Handoff> | null => {
		const held = heldFor(pass, pr);
		if (held !== null && held.input.sessionId !== sessionId) throw new Error("This PR already has another babysitting session.");
		if (babysitsAnotherPr(pass, pr, sessionId)) throw new Error("This session already babysits another PR.");
		return held;
	};
	type Act = (item: Held<Handoff>, input: Advance, report: (error: string) => void) => Promise<void>;
	const leaveBe: Act = async () => {};
	const revive: Act = (item, input) => input.revive(item.input.sessionId);
	const move: Act = (item, input) => input.move(item.input.sessionId);
	const adopt: Act = async (item, input) => { await input.watch(item.input); await input.pass.tend.requests.settle({ id: item.id, result: { sessionId: item.input.sessionId } }); };
	const compactThen = (next: Act): Act => async (item, input, report) => {
		try { await input.compact(item.input.sessionId); } catch (error) { report(`The session goes on uncompacted: ${messageOf(error)}`); }
		await next(item, input, report);
	};
	/** What this tick does with a handoff, read top-down; the last entry always holds. */
	const STEPS: readonly { holds: (facts: Facts) => boolean; act: Act }[] = [
		{ holds: ({ session, isSource, isDestination }) => session === null || !(isSource || isDestination), act: leaveBe },
		{ holds: ({ session }) => session !== null && !session.alive, act: revive },
		{ holds: ({ session }) => session !== null && !isIdle(session), act: leaveBe },
		{ holds: ({ isDestination }) => !isDestination, act: compactThen(move) },
		{ holds: ({ isSource }) => isSource, act: compactThen(adopt) },
		{ holds: () => true, act: adopt },
	];
	const actOn = (facts: Facts): Act => (STEPS.find((entry) => entry.holds(facts)) ?? STEPS[STEPS.length - 1]!).act;
	return {
		request: async (input: { pass: RequestPass; pr: number; sessionId: string; source: string; prepare(): Promise<Babysitter> }) => {
			if (!isPr(input.pr)) throw new Error("Supply a positive PR number.");
			const held = heldBy(input.pass, input.pr, input.sessionId);
			if (held !== null) return answerOf(held);
			const worker = await input.prepare();
			if (worker.sessionId !== input.sessionId) throw new Error("The babysitter must be the calling session.");
			heldBy(input.pass, input.pr, input.sessionId);
			const handoff: Handoff = { ...worker, pr: input.pr, source: input.source };
			await input.pass.tend.requests.open({ to, kind: BABYSIT, input: handoff, id: idOf(input.pr) });
			return answerOf({ input: handoff, outcome: { state: "pending" } });
		},
		advance: (input: Advance) => serial(async () => {
			const errors: { pr: number; error: string }[] = [];
			for (const item of standing(input.pass).filter((request) => request.outcome.state === "pending")) {
				const session = input.sessions.find((candidate) => candidate.id === item.input.sessionId) ?? null;
				const facts: Facts = { session, isSource: input.contextId === item.input.source, isDestination: input.contextId === input.destination };
				const report = (error: string) => { errors.push({ pr: item.input.pr, error }); };
				try { await actOn(facts)(item, input, report); } catch (error) { report(messageOf(error)); }
			}
			return errors;
		}),
	};
};

type Context = { sessions: readonly { id: string }[] };
/** Who stands where: this context's id, and the PRs context's — where the handoff goes. */
export type Contexts = { me: string; prs: string };

/** The handed-over session joins the PRs roster, so the store's roster read sees it. */
export const registerBabysitter = (roster: WorkerRoster, item: Handoff) =>
	roster.mutate((entries) => {
		const existing = entries.find((entry) => entry.sessionId === item.sessionId);
		if (existing !== undefined) return { entries, result: undefined };
		return {
			entries: [...entries, {
				slot: item.slot, sessionId: item.sessionId, role: "frontline", supervisor: null, root: item.slot,
				origin: { kind: "context", contextId: "prs", goal: `Babysit PR #${item.pr}` },
				goal: `Babysit PR #${item.pr}`, workspace: { mode: "shared", cwd: item.checkout },
			}],
			result: undefined,
		};
	});

/** The calling Worker's checkout, and that it stands on this PR's head branch. */
const babysitterOf = async (tend: ManagedCommandHost, sessionId: string, headRefName: string, source: string, catalog: ManagedRepositories): Promise<Babysitter> => {
	const roots = [defaultRosterRoot(process.env, source), defaultRosterRoot(process.env, "prs")];
	const entries = (await Promise.all(roots.map((root) => createWorkerRoster({ root, catalog }).entries()))).flat();
	const entry = entries.find((candidate) => candidate.sessionId === sessionId && candidate.archived !== true);
	if (entry?.workspace === undefined || entry.workspace.mode === "foreign") throw new Error("Babysitting requires a recorded Worker checkout for the calling session.");
	const checkout = entry.workspace.cwd;
	const runner = createManagedCommandRunner(tend);
	const branch = (await runChecked(runner, ["git", "-C", checkout, "branch", "--show-current"])).trim();
	if (branch !== headRefName) throw new Error("The calling Worker's checkout must be on this PR's head branch.");
	return { sessionId, slot: entry.slot, checkout, checkoutOwner: "workers" };
};

/** The handoff as one context works it: a Worker's request to PRs, and this context's part of every pass — the source compacts and moves, PRs binds the watch. */
export const babysittingOf = (settings: Settings, contexts: Contexts, catalog: ManagedRepositories) => {
	const handoff = createPrBabysitting(contexts.prs);
	let lastReported = new Map<number, string>();
	return {
		request: (tend: ManagedCommandHost & RequestPass["tend"], ctx: Context & RequestPass["ctx"], prNumber: number, babysitter: string) => {
			if (!ctx.sessions.some((session) => session.id === babysitter)) throw new Error("The babysitting session must belong to this context.");
			return handoff.request({
				pass: { tend, ctx }, pr: prNumber, sessionId: babysitter, source: contexts.me,
				prepare: async () => {
					const parsed = JSON.parse(await runChecked(createManagedCommandRunner(tend), ["gh", "pr", "view", String(prNumber), "--repo", `${settings.owner}/${settings.repo}`, "--json", "number,headRefName,author,state"])) as { number: number; headRefName: string; author: { login: string }; state: string };
					if (parsed.author.login.toLowerCase() !== settings.me.toLowerCase()) throw new Error("Babysit is only available for your authored PRs.");
					if (parsed.state !== "OPEN") throw new Error(`Pull request #${prNumber} is ${parsed.state.toLowerCase()}.`);
					return babysitterOf(tend, babysitter, parsed.headRefName, contexts.me, catalog);
				},
			});
		},
		advance: async (input: Omit<Advance, "contextId" | "destination">) => {
			const reported = await handoff.advance({ ...input, contextId: contexts.me, destination: contexts.prs });
			const standing = new Map(reported.map((item) => [item.pr, item.error]));
			for (const [pr, error] of standing) if (lastReported.get(pr) !== error) console.error(`[${contexts.me}] babysit #${pr}: ${error}`);
			lastReported = standing;
		},
	};
};
