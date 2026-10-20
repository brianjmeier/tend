import type { StationRequest } from "tend";

import { isRecord } from "./decode";
import { isStillPending, settleOnce, type RequestPass } from "./request-pass";

export const REVISE = "revise";
export const REVISE_UNMOVED = "revise-unmoved";

export type Revision = { pr: number; head: string; branch: string; brief: string; movingSession: string | null };
export type Answered = { sessionId: string; reply: string };

export const LEAD_PASSES_AT_MOST = 20;
export const WAKE_PASSES_AT_MOST = 4;
export const MOVE_PASSES_AT_MOST = 40;

const isPr = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";

export const decodeRevision = (raw: unknown): Revision => {
	if (!isRecord(raw) || !isPr(raw.pr) || !isWord(raw.head) || !isWord(raw.branch) || !isWord(raw.brief) || !(raw.movingSession === null || isWord(raw.movingSession))) throw new Error("Invalid PR revision request.");
	return { pr: raw.pr, head: raw.head, branch: raw.branch, brief: raw.brief, movingSession: raw.movingSession };
};

export type RevisionRequest =
	| { id: string; revision: Revision; state: "pending" }
	| { id: string; revision: Revision; state: "answered"; answer: Answered }
	| { id: string; revision: Revision; state: "refused"; refusal: string };

export const revisionRequestOf = (request: StationRequest): RevisionRequest[] => {
	let revision: Revision;
	try { revision = decodeRevision(request.input); } catch { return []; }
	const { outcome } = request;
	if (outcome.state === "refused") return [{ id: request.id, revision, state: "refused", refusal: outcome.refusal }];
	if (outcome.state === "pending") return [{ id: request.id, revision, state: "pending" }];
	const answer = decodeAnswered(outcome.result);
	return answer === null ? [] : [{ id: request.id, revision, state: "answered", answer }];
};

export const decodeAnswered = (raw: unknown): Answered | null =>
	isRecord(raw) && isWord(raw.sessionId) && typeof raw.reply === "string" ? { sessionId: raw.sessionId, reply: raw.reply } : null;

export const revisionsAsked = (requests: readonly StationRequest[]): StationRequest[] =>
	requests.filter((request) => request.kind === REVISE && request.outcome.state === "pending");

export type Standing = { isRunning: boolean; isAsking: boolean; hasDone: boolean; reply: string };

export type Reach = {
	station: string;
	ownerOf: (pr: number) => string | null;
	lead: () => Promise<string>;
	send: (sessionId: string, body: string, requestId: string) => Promise<void>;
	standing: (sessionId: string, since: string) => Promise<Standing>;
	isComing: (sessionId: string) => Promise<boolean>;
};

export type Progress = { passes: number; leaded: boolean; leadedAt: number; foundAt: number | null; sawRunning: boolean; unmoved: boolean };
export type Progresses = Record<string, Progress>;
export type Persist = { read: () => Promise<Progresses>; write: (all: Progresses) => Promise<void> };

export const decodeProgresses = (raw: unknown): Progresses => {
	if (!isRecord(raw)) throw new Error("Invalid revision progress file.");
	return Object.fromEntries(Object.entries(raw).flatMap(([id, value]) =>
		isRecord(value) && typeof value.passes === "number" && typeof value.leaded === "boolean" && typeof value.leadedAt === "number" && (value.foundAt === null || typeof value.foundAt === "number") && typeof value.sawRunning === "boolean" && typeof value.unmoved === "boolean"
			? [[id, { passes: value.passes, leaded: value.leaded, leadedAt: value.leadedAt, foundAt: value.foundAt, sawRunning: value.sawRunning, unmoved: value.unmoved }]]
			: []));
};

const leadBriefOf = (station: string, requestId: string, revision: Revision): string => [
	`Pull Requests needs a Worker for PR #${revision.pr} (${revision.branch}): its self-review asked for changes, and no Worker on this page works that PR.`,
	`Resolve request ${requestId} with \`actions.${station}.resolveRevision\`: give \`requestId\` and, when a Worker already works this PR or its ticket, that Worker's \`sessionId\`; leave \`sessionId\` out to start one. Workers sends it the findings itself. Then end your turn.`,
	"The findings:",
	revision.brief,
].join("\n\n");

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

class ReachFailed extends Error {}

export const unmovedAsked = (requests: readonly StationRequest[]): StationRequest[] =>
	requests.filter((request) => request.kind === REVISE_UNMOVED && request.outcome.state === "pending");

const quietlySettled = async (pass: RequestPass, id: string, refusal: string): Promise<void> => {
	try { await settleOnce(pass.tend.requests, id, { refusal }); }
	catch (error) { console.warn(`[workers] the refusal of ${id} could not be saved: ${messageOf(error)}`); }
};

const via = async <T>(run: () => Promise<T>): Promise<T> => {
	try { return await run(); }
	catch (error) { throw new ReachFailed(messageOf(error)); }
};

export const createRevising = (persist: Persist) => {
	const advance = async (pass: RequestPass, reach: Reach, all: Progresses, request: StationRequest): Promise<void> => {
		const revision = decodeRevision(request.input);
		const state = all[request.id] ?? { passes: 0, leaded: false, leadedAt: 0, foundAt: null, sawRunning: false, unmoved: false };
		all[request.id] = state;
		state.passes += 1;
		const settle = async (answer: Parameters<typeof settleOnce>[2]) => {
			delete all[request.id];
			await settleOnce(pass.tend.requests, request.id, answer);
		};
		const owner = reach.ownerOf(revision.pr);
		if (owner === null) {
			const isComing = revision.movingSession !== null && !state.unmoved && state.passes <= MOVE_PASSES_AT_MOST && (await via(() => reach.isComing(revision.movingSession!)));
			if (!state.leaded && !isComing) {
				await via(async () => reach.send(await reach.lead(), leadBriefOf(reach.station, request.id, revision), `lead-${request.id}`));
				state.leaded = true;
				state.leadedAt = state.passes;
			} else if (state.leaded && state.passes - state.leadedAt > LEAD_PASSES_AT_MOST) await settle({ refusal: "No Worker took the findings." });
			return;
		}
		state.foundAt ??= state.passes;
		await via(() => reach.send(owner, revision.brief, request.id));
		const standing = await via(() => reach.standing(owner, request.openedAt));
		if (standing.isRunning) state.sawRunning = true;
		const isIdle = !standing.isRunning && !standing.isAsking;
		const isWoken = state.sawRunning || state.passes - state.foundAt >= WAKE_PASSES_AT_MOST;
		if (isIdle && (standing.hasDone || isWoken)) await settle({ result: { sessionId: owner, reply: standing.reply } satisfies Answered });
	};

	return {
		pass: async (pass: RequestPass, reach: Reach): Promise<void> => {
			const all = await persist.read();
			const before = JSON.stringify(all);
			const waiting = await Promise.all(revisionsAsked(pass.ctx.requests).map(async (request) => ({ request, isPending: await isStillPending(pass.tend.requests, request.id) })));
			const open = waiting.filter((entry) => entry.isPending).map((entry) => entry.request);
			for (const word of unmovedAsked(pass.ctx.requests)) {
				const target = isRecord(word.input) && isWord(word.input.request) ? word.input.request : null;
				if (target !== null) all[target] = { ...(all[target] ?? { passes: 0, leaded: false, leadedAt: 0, foundAt: null, sawRunning: false }), unmoved: true };
				await settleOnce(pass.tend.requests, word.id, { result: { noted: target !== null } });
			}
			for (const request of open) {
				try { await advance(pass, reach, all, request); }
				catch (error) {
					console.warn(`[workers] the revision request ${request.id} was refused: ${messageOf(error)}`);
					delete all[request.id];
					await quietlySettled(pass, request.id, messageOf(error));
				}
			}
			const openIds = new Set(open.map((request) => request.id));
			for (const id of Object.keys(all).filter((known) => !openIds.has(known))) delete all[id];
			if (JSON.stringify(all) !== before) await persist.write(all);
		},
	};
};
