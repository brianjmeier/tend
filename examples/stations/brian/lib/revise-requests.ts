import type { StationRequest } from "tend";

import { isRecord } from "./decode";
import { isStillPending, settleOnce, type RequestPass } from "./request-pass";

export const REVISE = "revise";

export type Revision = { pr: number; head: string; brief: string };

const isPr = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";

export const decodeRevision = (raw: unknown): Revision => {
	if (!isRecord(raw) || !isPr(raw.pr) || !isWord(raw.head) || !isWord(raw.brief)) throw new Error("Invalid PR revision request.");
	return { pr: raw.pr, head: raw.head, brief: raw.brief };
};

export const revisionsAsked = (requests: readonly StationRequest[]): StationRequest[] =>
	requests.filter((request) => request.kind === REVISE && request.outcome.state === "pending");

export type Reach = {
	ownerOf: (pr: number) => string | null;
	lead: () => Promise<string>;
	send: (sessionId: string, body: string, requestId: string) => Promise<void>;
};

export type Reached = { sessionId: string; via: "owner" | "lead" };

const leadBriefOf = (revision: Revision): string => [
	`Pull Requests hands back PR #${revision.pr} at head ${revision.head}: its self-review asked for changes, and no Worker on this page holds that PR.`,
	`Find the Worker that built it (its branch or ticket in the overview) and mail it the brief below. If there is none, start one with \`delegate\` whose \`refs\` include {"kind": "pr", "id": "#${revision.pr}"} so the PR stays bound to it, and whose goal is the brief. Then end your turn; do not answer this mail with a verdict.`,
	"The brief:",
	revision.brief,
].join("\n\n");

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const reachedBy = async (request: StationRequest, reach: Reach): Promise<Reached> => {
	const revision = decodeRevision(request.input);
	const owner = reach.ownerOf(revision.pr);
	if (owner !== null) {
		await reach.send(owner, revision.brief, request.id);
		return { sessionId: owner, via: "owner" };
	}
	const lead = await reach.lead();
	await reach.send(lead, leadBriefOf(revision), request.id);
	return { sessionId: lead, via: "lead" };
};

export const reviseRequested = async (pass: RequestPass, reach: Reach): Promise<void> => {
	for (const request of revisionsAsked(pass.ctx.requests)) {
		if (!(await isStillPending(pass.tend.requests, request.id))) continue;
		try { await settleOnce(pass.tend.requests, request.id, { result: await reachedBy(request, reach) }); }
		catch (error) { await settleOnce(pass.tend.requests, request.id, { refusal: messageOf(error) }); }
	}
};
