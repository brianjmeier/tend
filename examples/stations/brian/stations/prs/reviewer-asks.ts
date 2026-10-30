import type { SessionAskRequest } from "tend";

import { askBrianForReviewers, brianChoseReviewers, brianDeclinedReviewers, cannotAskForReviewers, choosesReviewers, NO_ONE_TO_ASK_FOR_REVIEWERS, reviewerQuestion, type ReviewerSource } from "./lib/reviewer-requests";

/** The session whose reviewer request Pull Requests put to Brian. */
export type Requester = { sessionId: string; callsign: string };
/** One question to Brian for one set of reviewers on one PR, the sessions that asked for it, and his answer once he gave it. */
export type ReviewerAsk = { repo: string; pr: number; logins: readonly string[]; ask: string; requesters: readonly Requester[]; answer: string | null; told: boolean };
export type ReviewerAsker = { ask: (request: SessionAskRequest) => Promise<{ id: string } | null>; answerOf: (ask: string) => string | null };
export type ReviewerRequest = { repo: string; pr: number; logins: readonly string[]; requester: Requester };
export type Tell = (sessionId: string, body: string, requestId: string) => Promise<void>;

export const reviewerAsksPath = (statePath: string): string => `${statePath}.reviewer-asks.json`;
export const reviewerAsksText = (asks: readonly ReviewerAsk[]): string => JSON.stringify({ version: 1, asks });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");
const isRequester = (value: unknown): value is Requester => isRecord(value) && typeof value.sessionId === "string" && typeof value.callsign === "string";
const isAsk = (value: unknown): value is ReviewerAsk =>
	isRecord(value) && typeof value.repo === "string" && typeof value.pr === "number" && isStrings(value.logins) && typeof value.ask === "string"
	&& Array.isArray(value.requesters) && value.requesters.every(isRequester) && (value.answer === null || typeof value.answer === "string") && typeof value.told === "boolean";

export const readReviewerAsks = (text: string | null): readonly ReviewerAsk[] => {
	if (text === null) return [];
	const value: unknown = JSON.parse(text);
	if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.asks) || !value.asks.every(isAsk)) throw new Error("Invalid PR reviewer asks file.");
	return value.asks;
};

const keyOf = (repo: string, pr: number, logins: readonly string[]): string => `${repo}#${pr}:${logins.map((login) => login.toLowerCase()).sort().join(",")}`;
const chose = (each: ReviewerAsk): boolean => each.answer !== null && choosesReviewers(each.answer, each.logins, each.pr);

const requestOf = ({ repo, pr, logins, requester }: ReviewerRequest): SessionAskRequest => ({
	context: `${requester.callsign} asks for ${logins.join(", ")} to review #${pr} in ${repo}. Only you choose reviewers.`,
	questions: [{
		question: reviewerQuestion(logins, pr),
		options: [
			{ label: "Yes", consequence: `Pull Requests tells ${requester.callsign}, and its request for ${logins.join(", ")} on #${pr} goes through.` },
			{ label: "No", consequence: `Pull Requests tells ${requester.callsign} not to request them. Answer in your own words to name other reviewers.` },
		],
	}],
	waits: false,
	assumption: `No one is asked to review #${pr} until you answer.`,
});

/** Pull Requests' questions to Brian for agents' reviewer requests: raised once per PR and set of logins, read back as his "answer" source, and told to each session that asked. */
export const reviewerAsks = (saved: readonly ReviewerAsk[], save: (asks: readonly ReviewerAsk[]) => Promise<void>, warn: (line: string) => void) => {
	let asks = saved;
	const store = async (next: readonly ReviewerAsk[]) => {
		await save(next);
		asks = next;
	};

	/** The refusal for a request Brian has not chosen: the open question it joins, a new one, or his answer that chose otherwise. */
	const raise = async (asker: ReviewerAsker, request: ReviewerRequest): Promise<string> => {
		const key = keyOf(request.repo, request.pr, request.logins);
		const standing = asks.find((each) => keyOf(each.repo, each.pr, each.logins) === key);
		if (standing !== undefined && standing.answer !== null) return `Brian chooses reviewers. ${brianDeclinedReviewers(standing.logins, standing.pr, standing.answer)}`;
		if (standing !== undefined) {
			const joined = standing.requesters.some((each) => each.sessionId === request.requester.sessionId) ? standing : { ...standing, requesters: [...standing.requesters, request.requester] };
			if (joined !== standing) await store(asks.map((each) => (each === standing ? joined : each)));
			return askBrianForReviewers(standing.logins, standing.pr);
		}
		const asked = await asker.ask(requestOf(request)).catch((error: unknown) => cannotAskForReviewers(error instanceof Error ? error.message : String(error)));
		if (asked === null) return NO_ONE_TO_ASK_FOR_REVIEWERS;
		if (typeof asked === "string") return asked;
		await store([...asks, { repo: request.repo, pr: request.pr, logins: request.logins, ask: asked.id, requesters: [request.requester], answer: null, told: false }]);
		return askBrianForReviewers(request.logins, request.pr);
	};

	/** Reads Brian's answers and tells each requesting session once. */
	const take = async (asker: ReviewerAsker, tell: Tell): Promise<void> => {
		const answered = asks.map((each) => (each.answer === null ? { ...each, answer: asker.answerOf(each.ask) } : each));
		const untold = answered.filter((each) => each.answer !== null && !each.told);
		if (untold.length === 0) return;
		for (const each of untold) {
			const body = chose(each) ? brianChoseReviewers(each.logins, each.pr) : brianDeclinedReviewers(each.logins, each.pr, each.answer!);
			for (const requester of each.requesters) {
				try { await tell(requester.sessionId, body, `reviewer-ask:${each.ask}:${requester.sessionId}`); }
				catch (error) { warn(`[prs] ${requester.callsign} was not told Brian's answer on #${each.pr}: ${error instanceof Error ? error.message : String(error)}`); }
			}
		}
		await store(answered.map((each) => (each.answer !== null ? { ...each, told: true } : each)));
	};

	const sourcesOf = (repo: string, pr: number): readonly ReviewerSource[] =>
		asks.filter((each) => each.repo === repo && each.pr === pr && chose(each)).map((each) => ({ kind: "answer", answer: each.answer!, logins: each.logins }));

	return { raise, take, sourcesOf };
};

export type ReviewerAsks = ReturnType<typeof reviewerAsks>;
