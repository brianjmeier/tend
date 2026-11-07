import type { SessionAskRequest } from "tend";

import { askBrianForReviewers, brianChoseReviewers, brianDeclinedReviewers, cannotAskForReviewers, NO_ONE_TO_ASK_FOR_REVIEWERS, prsWords, reviewerQuestion, sourceNaming, type ReviewerSource } from "../reviewer-requests";
import { readReviewerAnswer, type Person } from "./reviewer-answers";

export type { Person } from "./reviewer-answers";
/** The session whose reviewer request Fixers put to Brian. */
export type Requester = { sessionId: string; callsign: string };
/** One question to Brian for one set of reviewers on one or more PRs, the sessions that asked for it, his answer once he gave it, and the logins it chose. */
export type ReviewerAsk = { repo: string; prs: readonly number[]; logins: readonly string[]; ask: string; raisedAt: number; requesters: readonly Requester[]; answer: string | null; chosen: readonly string[] | null; chosenPrs: readonly number[] | null; told: boolean };
export type ReviewerAsker = { ask: (request: SessionAskRequest) => Promise<{ id: string } | null>; answerOf: (ask: string) => string | null; withdraw: ((ask: string, why: string) => Promise<unknown>) | null };
export type ReviewerRequest = { repo: string; pr: number; logins: readonly string[]; requester: Requester };
export type Tell = (sessionId: string, body: string, requestId: string) => Promise<void>;
/** How Fixers tells sessions Brian's answer, and the people he may name in it. */
export type Reply = { tell: Tell; peopleOf: PeopleOf };
/** The people Brian may name for a question in this repository: the asked logins and the reviewers the station knows, with their display names. */
export type PeopleOf = (repo: string, asked: readonly string[]) => Promise<readonly Person[]>;

export const BATCH_WINDOW_MS = 10 * 60_000;

export const reviewerAsksPath = (statePath: string): string => `${statePath}.reviewer-asks.json`;
export const reviewerAsksText = (asks: readonly ReviewerAsk[]): string => JSON.stringify({ version: 3, asks });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");
const isRequester = (value: unknown): value is Requester => isRecord(value) && typeof value.sessionId === "string" && typeof value.callsign === "string";
const isShared = (value: Record<string, unknown>): boolean =>
	typeof value.repo === "string" && isStrings(value.logins) && typeof value.ask === "string"
	&& Array.isArray(value.requesters) && value.requesters.every(isRequester) && (value.answer === null || typeof value.answer === "string") && typeof value.told === "boolean";
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");
type BatchedAsk = Omit<ReviewerAsk, "chosenPrs">;
const isBatchedAsk = (value: unknown): value is BatchedAsk =>
	isRecord(value) && isShared(value) && isNumbers(value.prs) && typeof value.raisedAt === "number" && (value.chosen === null || isStrings(value.chosen));
const isAsk = (value: unknown): value is ReviewerAsk => isRecord(value) && (value.chosenPrs === null || isNumbers(value.chosenPrs)) && isBatchedAsk(value);
const fromBatched = (each: BatchedAsk): ReviewerAsk => ({ ...each, chosenPrs: each.answer === null ? null : readReviewerAnswer(each.answer, each.logins, each.prs, []).prs });
type FirstAsk = Omit<ReviewerAsk, "fixers" | "raisedAt" | "chosen" | "chosenPrs"> & { pr: number };
const isFirstAsk = (value: unknown): value is FirstAsk => isRecord(value) && isShared(value) && typeof value.pr === "number";
const fromFirst = ({ pr, ...rest }: FirstAsk): ReviewerAsk => {
	const read = rest.answer === null ? null : readReviewerAnswer(rest.answer, rest.logins, [pr], []);
	return { ...rest, prs: [pr], raisedAt: 0, chosen: read?.chosen ?? null, chosenPrs: read?.prs ?? null };
};

export const readReviewerAsks = (text: string | null): readonly ReviewerAsk[] => {
	if (text === null) return [];
	const value: unknown = JSON.parse(text);
	if (isRecord(value) && value.version === 3 && Array.isArray(value.asks) && value.asks.every(isAsk)) return value.asks;
	if (isRecord(value) && value.version === 2 && Array.isArray(value.asks) && value.asks.every(isBatchedAsk)) return value.asks.map(fromBatched);
	if (isRecord(value) && value.version === 1 && Array.isArray(value.asks) && value.asks.every(isFirstAsk)) return value.asks.map(fromFirst);
	throw new Error("Invalid PR reviewer asks file.");
};

const loginsKey = (logins: readonly string[]): string => logins.map((login) => login.toLowerCase()).sort().join(",");
const sameLogins = (each: ReviewerAsk, logins: readonly string[]): boolean => loginsKey(each.logins) === loginsKey(logins);
const coversAll = (chosen: readonly string[], asked: readonly string[]): boolean => asked.every((login) => chosen.some((each) => each.toLowerCase() === login.toLowerCase()));
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const requestOf = (repo: string, prs: readonly number[], logins: readonly string[], requesters: readonly Requester[]): SessionAskRequest => {
	const who = [...new Set(requesters.map((each) => each.callsign))].join(", ");
	const on = prsWords(prs);
	return {
		context: `${who} asks for ${logins.join(", ")} to review ${on} in ${repo}. Only you choose reviewers.`,
		questions: [{
			question: reviewerQuestion(logins, prs),
			options: [
				{ label: "Yes", consequence: `Fixers tells ${who}, and its request for ${logins.join(", ")} on ${on} goes through.` },
				{ label: "No", consequence: `Fixers tells ${who} not to request them. Answer in your own words to name other reviewers.` },
			],
		}],
		waits: false,
		assumption: `No one is asked to review ${on} until you answer.`,
	};
};

/** Fixers' questions to Brian for agents' reviewer requests: one per session and set of logins within ten minutes, covering every PR it asked for, read back as his "answer" source for each, and told to each session that asked. */
export const reviewerAsks = (saved: readonly ReviewerAsk[], save: (asks: readonly ReviewerAsk[]) => Promise<void>, warn: (line: string) => void, now: () => number) => {
	let asks = saved;
	const store = async (next: readonly ReviewerAsk[]) => {
		await save(next);
		asks = next;
	};
	const asking = async (asker: ReviewerAsker, request: SessionAskRequest): Promise<{ id: string } | string> => {
		const asked = await asker.ask(request).catch((error: unknown) => cannotAskForReviewers(messageOf(error)));
		return asked === null ? NO_ONE_TO_ASK_FOR_REVIEWERS : asked;
	};

	const joinable = (asker: ReviewerAsker, request: ReviewerRequest): ReviewerAsk | undefined =>
		asker.withdraw === null ? undefined : asks.find((each) => each.repo === request.repo && sameLogins(each, request.logins) && each.answer === null && asker.answerOf(each.ask) === null
			&& each.requesters.some((requester) => requester.sessionId === request.requester.sessionId) && now() - each.raisedAt <= BATCH_WINDOW_MS);

	const peopleFor = async (each: ReviewerAsk, answer: string, peopleOf: PeopleOf): Promise<readonly Person[]> => {
		if (/^\s*(?:yes|no)\b\W*$/i.test(answer)) return [];
		return peopleOf(each.repo, each.logins).catch((error: unknown) => {
			warn(`[prs] the reviewers Brian may have named on ${prsWords(each.prs)} were not read, so only exact logins count: ${messageOf(error)}`);
			return [];
		});
	};

	/** Records Brian's answer to one question and tells each requesting session but the one already answered in its own call. */
	const settle = async (each: ReviewerAsk, answer: string, reply: Reply, answered: string | null): Promise<ReviewerAsk> => {
		const read = readReviewerAnswer(answer, each.logins, each.prs, await peopleFor(each, answer, reply.peopleOf));
		const said = coversAll(read.chosen, each.logins) && read.prs.length > 0 ? brianChoseReviewers(read.chosen, read.prs) : brianDeclinedReviewers(each.logins, each.prs, answer);
		const body = [said, ...read.unclear].join(" ");
		for (const requester of each.requesters.filter((requester) => requester.sessionId !== answered)) {
			try { await reply.tell(requester.sessionId, body, `reviewer-ask:${each.ask}:${requester.sessionId}`); }
			catch (error) { warn(`[prs] ${requester.callsign} was not told Brian's answer on ${prsWords(each.prs)}: ${messageOf(error)}`); }
		}
		return { ...each, answer, chosen: read.chosen, chosenPrs: read.prs, told: true };
	};

	/** Reads Brian's answers, records the logins each chooses, and tells each requesting session once. */
	const take = async (asker: ReviewerAsker, tell: Tell, peopleOf: PeopleOf): Promise<void> => {
		const answered: ReviewerAsk[] = [];
		for (const each of asks) {
			const answer = each.answer ?? asker.answerOf(each.ask);
			answered.push(answer === null || each.told ? each : await settle(each, answer, { tell, peopleOf }, null));
		}
		if (answered.some((each, index) => each !== asks[index])) await store(answered);
	};

	/** The source when Brian's answer to the standing question chose these reviewers, read here if no pass has read it yet; otherwise the refusal: the open question it joins or grows, a new one, or his answer that chose otherwise. */
	const raise = async (asker: ReviewerAsker, request: ReviewerRequest, reply: Reply): Promise<string | ReviewerSource> => {
		const found = asks.find((each) => each.repo === request.repo && each.prs.includes(request.pr) && sameLogins(each, request.logins));
		const answer = found === undefined ? null : found.answer ?? asker.answerOf(found.ask);
		const standing = found === undefined || answer === null || found.answer !== null ? found : await settle(found, answer, reply, request.requester.sessionId);
		if (standing !== found) await store(asks.map((each) => (each === found ? standing! : each)));
		const chosen = sourceNaming(sourcesOf(request.repo, request.pr), request.logins);
		if (chosen !== null) return chosen;
		if (standing !== undefined && standing.answer !== null) return `Brian chooses reviewers. ${brianDeclinedReviewers(standing.logins, standing.prs, standing.answer)}`;
		if (standing !== undefined) {
			const joined = standing.requesters.some((each) => each.sessionId === request.requester.sessionId) ? standing : { ...standing, requesters: [...standing.requesters, request.requester] };
			if (joined !== standing) await store(asks.map((each) => (each === standing ? joined : each)));
			return askBrianForReviewers(standing.logins, standing.prs);
		}
		const open = joinable(asker, request);
		if (open !== undefined) {
			const prs = [...open.prs, request.pr];
			const asked = await asking(asker, requestOf(request.repo, prs, open.logins, open.requesters));
			if (typeof asked === "string") return asked;
			await asker.withdraw!(open.ask, `asked again with #${request.pr} added`).catch((error: unknown) => warn(`[prs] the reviewer question for ${prsWords(open.prs)} stayed open after it was asked again: ${messageOf(error)}`));
			await store(asks.map((each) => (each === open ? { ...open, prs, ask: asked.id } : each)));
			return askBrianForReviewers(open.logins, prs);
		}
		const asked = await asking(asker, requestOf(request.repo, [request.pr], request.logins, [request.requester]));
		if (typeof asked === "string") return asked;
		await store([...asks, { repo: request.repo, prs: [request.pr], logins: request.logins, ask: asked.id, raisedAt: now(), requesters: [request.requester], answer: null, chosen: null, chosenPrs: null, told: false }]);
		return askBrianForReviewers(request.logins, request.pr);
	};

	const sourcesOf = (repo: string, pr: number): readonly ReviewerSource[] =>
		asks.filter((each) => each.repo === repo && each.answer !== null && each.chosen !== null && each.chosen.length > 0 && each.chosenPrs !== null && each.chosenPrs.includes(pr))
			.map((each) => ({ kind: "answer", answer: each.answer!, logins: each.chosen! }));

	/** Every question to Brian this keeps, by id: none of them is the ladder's to withdraw. */
	const held = (): readonly string[] => asks.map((each) => each.ask);

	return { raise, take, sourcesOf, held };
};

export type ReviewerAsks = ReturnType<typeof reviewerAsks>;
