import type { StationRequest } from "tend";

import { isRecord } from "./decode";
import { isStillPending, settleOnce, type RequestPass } from "./request-pass";

export const REVISE = "revise";

export type Revision = { pr: number; head: string; branch: string; brief: string };
export type Answered = { sessionId: string; reply: string };

export const LEAD_PASSES_AT_MOST = 20;
export const WAKE_PASSES_AT_MOST = 4;

const isPr = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";

export const decodeRevision = (raw: unknown): Revision => {
	if (!isRecord(raw) || !isPr(raw.pr) || !isWord(raw.head) || !isWord(raw.branch) || !isWord(raw.brief)) throw new Error("Invalid PR revision request.");
	return { pr: raw.pr, head: raw.head, branch: raw.branch, brief: raw.brief };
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

export type Standing = { isRunning: boolean; isAsking: boolean; reply: string };

export type Reach = {
	station: string;
	ownerOf: (pr: number) => string | null;
	lead: () => Promise<string>;
	send: (sessionId: string, body: string, requestId: string) => Promise<void>;
	standing: (sessionId: string, since: string) => Promise<Standing>;
};

const leadBriefOf = (station: string, requestId: string, revision: Revision): string => [
	`Pull Requests needs a Worker for PR #${revision.pr} (${revision.branch}): its self-review asked for changes, and no Worker on this page works that PR.`,
	`Resolve request ${requestId} with \`actions.${station}.resolveRevision\`: give \`requestId\` and, when a Worker already works this PR or its ticket, that Worker's \`sessionId\`; leave \`sessionId\` out to start one. Workers sends it the findings itself. Then end your turn.`,
	"The findings:",
	revision.brief,
].join("\n\n");

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

type Progress = { passes: number; leaded: boolean; foundAt: number | null; sawRunning: boolean };

export const createRevising = () => {
	const progress = new Map<string, Progress>();
	const progressOf = (id: string): Progress => {
		const standing = progress.get(id) ?? { passes: 0, leaded: false, foundAt: null, sawRunning: false };
		progress.set(id, standing);
		return standing;
	};

	const settle = async (pass: RequestPass, id: string, answer: Parameters<typeof settleOnce>[2]) => {
		progress.delete(id);
		await settleOnce(pass.tend.requests, id, answer);
	};

	const advance = async (pass: RequestPass, reach: Reach, request: StationRequest): Promise<void> => {
		const revision = decodeRevision(request.input);
		const state = progressOf(request.id);
		state.passes += 1;
		const owner = reach.ownerOf(revision.pr);
		if (owner === null) {
			if (!state.leaded) {
				await reach.send(await reach.lead(), leadBriefOf(reach.station, request.id, revision), `lead-${request.id}`);
				state.leaded = true;
				return;
			}
			if (state.passes > LEAD_PASSES_AT_MOST) await settle(pass, request.id, { refusal: "No Worker took the findings." });
			return;
		}
		state.foundAt ??= state.passes;
		await reach.send(owner, revision.brief, request.id);
		const standing = await reach.standing(owner, request.openedAt);
		if (standing.isRunning) state.sawRunning = true;
		if (standing.isRunning || standing.isAsking) return;
		if (state.sawRunning) await settle(pass, request.id, { result: { sessionId: owner, reply: standing.reply } satisfies Answered });
		else if (state.passes - state.foundAt >= WAKE_PASSES_AT_MOST) await settle(pass, request.id, { refusal: "The Worker did not pick the findings up." });
	};

	return {
		pass: async (pass: RequestPass, reach: Reach): Promise<void> => {
			for (const request of revisionsAsked(pass.ctx.requests)) {
				if (!(await isStillPending(pass.tend.requests, request.id))) continue;
				try { await advance(pass, reach, request); }
				catch (error) { await settle(pass, request.id, { refusal: messageOf(error) }); }
			}
		},
	};
};
