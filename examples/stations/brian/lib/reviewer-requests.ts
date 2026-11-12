import { CONVERSATION_MOVED } from "./fresh-read";
import { isRecord, isString } from "./decode";

/** Someone Brian may name as a reviewer: a GitHub login and its display name when GitHub has one. */
export type Person = { login: string; name: string | null };

/** Where a reviewer request comes from: only Brian names reviewers, by his own press, his answer to a ladder question, his reviewer rule, or his words in the asking session's own conversation. */
export type ReviewerSource =
	| { kind: "press" }
	| { kind: "answer"; answer: string; logins: readonly string[] }
	| { kind: "rule"; logins: readonly string[] }
	| { kind: "words"; callsign: string; quote: string }
	| { kind: "decision"; ids: readonly string[] };

export const BRIAN_CHOOSES_REVIEWERS = "Brian chooses reviewers: request one through the ladder's question or his reviewer rule.";
/** One PR or several, as the reviewer question names them: "#4107", "#4107 and #4101", "#4107, #4101 and #4106". */
export type PrsAsked = number | readonly number[];
export const prsWords = (prs: PrsAsked): string => {
	const named = (typeof prs === "number" ? [prs] : prs).map((pr) => `#${String(pr)}`);
	return named.length === 1 ? named[0]! : `${named.slice(0, -1).join(", ")} and ${named.at(-1)!}`;
};
/** The one wording of the question Fixers puts to Brian for an agent's reviewer request. */
export const reviewerQuestion = (reviewers: readonly string[], prs: PrsAsked): string => `Request review from ${reviewers.join(", ")} on ${prsWords(prs)}?`;
export const askBrianForReviewers = (reviewers: readonly string[], prs: PrsAsked): string =>
	`Brian chooses reviewers, and his words in your conversation don't name ${reviewers.join(", ")}. Fixers asked him: "${reviewerQuestion(reviewers, prs)}". Only his answer there or his own words typed in your conversation count; his answer to a question you asked him yourself does not. You'll get a message when he answers; then call requestReview again.`;
export const brianChoseReviewers = (reviewers: readonly string[], prs: PrsAsked): string => `Brian said yes to ${reviewers.join(", ")} on ${prsWords(prs)}: call actions.fixers.requestReview again.`;
export const brianDeclinedReviewers = (reviewers: readonly string[], prs: PrsAsked, answer: string): string =>
	`Brian answered “${answer}” to "${reviewerQuestion(reviewers, prs)}": do not request them.`;
export const cannotAskForReviewers = (why: string): string =>
	`Brian chooses reviewers, and Fixers could not ask him: ${why}. Ask him in your own conversation, then call requestReview again, and your Safety reviewer reads his words.`;
export const NO_ONE_TO_ASK_FOR_REVIEWERS = cannotAskForReviewers("it has no lead session to ask him through yet");

const personWords = (login: string, people: readonly Person[]): string => {
	const name = people.find((person) => loginKey(person.login) === loginKey(login))?.name?.trim() ?? "";
	return name === "" ? login : `${login} (${name})`;
};

/** The claim Safety puts to a session's own reviewer before an agent's requestReview: each login with the person's known name, and the last question put to Brian or typed by him, which a short reply like "yes, request him" answers. */
export const reviewerClaim = (reviewers: readonly string[], pr: number, people: readonly Person[], lastQuestion: string | null): string => [
	`Brian named ${reviewers.map((login) => personWords(login, people)).join(", ")} as reviewer(s) for PR #${String(pr)}, or for a set of PRs that clearly includes it (like "all packs").`,
	...(lastQuestion === null ? [] : [`The last question put to Brian, or typed by him: ${JSON.stringify(lastQuestion)}. A short reply to it ("yes", "request him") refers to the people that question names, and only them.`]),
	"Say said: true only when his words name, or unambiguously refer to, every one of these logins; a goal a review would serve is not enough.",
].join(" ");

const NOT_NAMED_HERE = "Fixers takes it only on Brian's ladder answer or his reviewer rule.";

/** Safety's allow when it heard no words of Brian's naming the reviewers: Fixers refuses with Safety's why in it, so a wrong no explains itself. */
export const notSaidVerdict = (why: string): string => `${why} ${NOT_NAMED_HERE}`;

export const notSaidWhyOf = (checked: string | null): string | null => {
	if (checked === null || !checked.endsWith(` ${NOT_NAMED_HERE}`)) return null;
	const why = checked.slice(0, -NOT_NAMED_HERE.length - 1).trim();
	return why === "" ? null : why;
};

/** Safety's allow when it could not read the calling session's conversation: Fixers refuses with it, never as if Brian had said nothing. */
export const WORDS_UNREADABLE = `${CONVERSATION_MOVED}; call requestReview again.`;

const PEOPLE_VERSION = 1;
const isPerson = (value: unknown): value is Person =>
	typeof value === "object" && value !== null && "login" in value && typeof value.login === "string" && "name" in value && (value.name === null || typeof value.name === "string");

/** The people Fixers last read from GitHub for reviewer requests, kept for Safety's reviewer claim. */
export const readReviewerPeople = (text: string | null): readonly Person[] => {
	if (text === null) return [];
	const value: unknown = JSON.parse(text);
	if (typeof value !== "object" || value === null || !("version" in value) || value.version !== PEOPLE_VERSION || !("people" in value) || !Array.isArray(value.people) || !value.people.every(isPerson)) throw new Error("Invalid reviewer people file.");
	return value.people;
};

/** The kept people with the newly read ones in place of any of the same login. */
export const reviewerPeopleText = (kept: readonly Person[], read: readonly Person[]): string =>
	JSON.stringify({ version: PEOPLE_VERSION, people: [...kept.filter((person) => !read.some((each) => loginKey(each.login) === loginKey(person.login))), ...read] });

const WORDS_VERDICT = /^Brian, in words to (\S+): “([\s\S]*)”$/;

/** Safety's allow when Brian's own words in the calling session name the reviewers; Fixers reads it back as his choice. */
export const wordsVerdict = (callsign: string, quote: string): string => sourceWords({ kind: "words", callsign, quote });

export const wordsSourceOf = (checked: string | null): Extract<ReviewerSource, { kind: "words" }> | null => {
	const match = checked === null ? null : WORDS_VERDICT.exec(checked);
	return match === null ? null : { kind: "words", callsign: match[1]!, quote: match[2]! };
};

export const NO_REVIEWERS_LINE = "Do not request reviewers; Brian chooses them.";
export const NEVER_REQUEST_REVIEWERS = "Never request reviewers on a PR, by any tool or command: the person names them.";
export const LEAD_NEVER_REQUESTS_REVIEWERS = "Never request reviewers on your own, nor tell a worker to: Brian names them, by his answer to the ladder's question, his reviewer rule, or his own words to you naming them for that PR (then actions.fixers.requestReview).";

const loginKey = (login: string): string => login.trim().replace(/^@/, "").toLowerCase();

const SOURCE_WORDS: { readonly [K in ReviewerSource["kind"]]: (source: Extract<ReviewerSource, { kind: K }>) => string } = {
	press: () => "Brian's own press",
	answer: (source) => `Brian's answer “${source.answer}”`,
	rule: () => "Brian's reviewer rule",
	words: (source) => `Brian, in words to ${source.callsign}: “${source.quote}”`,
	decision: (source) => `Brian's saved decision${source.ids.length === 1 ? "" : "s"} ${source.ids.join(", ")}`,
};
export const sourceWords = (source: ReviewerSource): string => (SOURCE_WORDS[source.kind] as (each: ReviewerSource) => string)(source);

/** The first of Brian's sources that names every login asked for, or null when none does. */
export const sourceNaming = (sources: readonly ReviewerSource[], logins: readonly string[]): ReviewerSource | null => {
	const asked = logins.map(loginKey).filter((login) => login !== "");
	if (asked.length === 0) return null;
	return sources.find((source) => source.kind === "press" || ((source.kind === "answer" || source.kind === "rule") && asked.every((login) => source.logins.some((named) => loginKey(named) === login)))) ?? null;
};

const ASKS_FOR_REVIEWER: readonly RegExp[] = [
	/\b(?:request|add|assign)(?:s|ed|ing)?\s+(?:(?:an?|the|some|one|two)\s+)?(?:[\w-]+\s+)?reviewers?\b/i,
	/\brequest(?:s|ed|ing)?\s+(?:an?\s+)?(?:[\w-]+\s+)?reviews?\s+from\b/i,
	/\b(?:add|assign)\w*\s+@?[\w-]+\s+as\s+(?:an?\s+)?reviewers?\b/i,
	/--add-reviewer|requested_reviewers|requestReview/i,
];

export const asksForReviewer = (instruction: string): boolean => ASKS_FOR_REVIEWER.some((pattern) => pattern.test(instruction));

/** A fix instruction that asks to request a reviewer keeps its words and gains the rule, so the fixer is never told the opposite of it. */
export const withoutReviewerAsk = (instruction: string | null): string | null =>
	instruction === null || !asksForReviewer(instruction) ? instruction : `${instruction.trimEnd()}\n\n${NO_REVIEWERS_LINE}`;

const GH_PR_REVIEWERS = /\bgh\s+pr\s+(?:edit|create)\b.*\s(?:--add-reviewer|--reviewer|-r)(?:[\s=]|$)/;
const GH_API = /\bgh\s+api\b/;
const API_REVIEWERS = /requested_reviewers|requestReviews/;
const API_METHOD = /\s(?:-X|--method)[\s=]*(\w+)/i;
const API_FIELDS = /\s(?:-f|-F|--field|--raw-field|--input)[\s=]/;
const isApiPost = (segment: string): boolean => {
	const method = API_METHOD.exec(segment)?.[1]?.toUpperCase();
	return method === undefined ? API_FIELDS.test(segment) || /\bgraphql\b/.test(segment) : method === "POST";
};

export const requestsReviewerByShell = (command: string): boolean =>
	command.split(/[|;&\n]/).some((segment) => GH_PR_REVIEWERS.test(segment) || (GH_API.test(segment) && API_REVIEWERS.test(segment) && isApiPost(segment)));

const MCP_REVIEWER_WRITES: readonly string[] = ["request_reviewers", "request_review", "request_copilot_review"];

/** A GitHub tool call that requests reviewers: a request tool, or a pull request write carrying reviewers. */
export const requestsReviewerByTool = (tool: string, input: unknown): boolean => {
	const [, server = "", name = ""] = /^mcp__(.+)__([^_].*?)$/.exec(tool) ?? [];
	if (!server.toLowerCase().includes("github")) return false;
	if (MCP_REVIEWER_WRITES.includes(name)) return true;
	return typeof input === "object" && input !== null && ("reviewers" in input || "team_reviewers" in input);
};

/** A Safety decision as its decisions action lists it: Brian saved it when savedAt is set. */
export type SavedDecision = { id: string; text: string; expiresAt: string; savedAt: string | null; revokedAt: string | null };
export type DecisionAsk = { pr: number; logins: readonly string[]; callsign: string; now: number };

const CLAUSE_BREAK = /\n|;|\(\d+\)|(?<=[.!?])\s+/;
const CALLSIGN = /(?<![\w@#/-])[a-z]+-[a-z]+(?![\w-])/g;
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const namesWord = (text: string, word: string): boolean => new RegExp(`(?<![\\w-])@?${escaped(word)}(?![\\w-])`, "i").test(text);
const namesPr = (text: string, pr: number): boolean => new RegExp(`#${String(pr)}(?!\\d)`).test(text);
const isLive = (decision: SavedDecision, now: number): boolean => decision.savedAt !== null && decision.savedAt !== "" && decision.revokedAt === null && Date.parse(decision.expiresAt) > now;

const clauseNaming = (clause: string, ask: DecisionAsk, login: string): boolean => {
	if (!namesPr(clause, ask.pr) || !namesWord(clause, login) || !/\brequest/i.test(clause) || !/\breview/i.test(clause)) return false;
	const sessions = (clause.match(CALLSIGN) ?? []).filter((word) => !ask.logins.some((asked) => loginKey(asked) === word));
	return sessions.length === 0 || sessions.includes(ask.callsign.toLowerCase());
};

/** Brian's live saved decisions that together name every login asked for on this PR, or null when they do not. */
export const decisionNaming = (decisions: readonly SavedDecision[], ask: DecisionAsk): Extract<ReviewerSource, { kind: "decision" }> | null => {
	const asked = ask.logins.map(loginKey).filter((login) => login !== "");
	const live = decisions.filter((decision) => isLive(decision, ask.now));
	const covering = asked.map((login) => live.find((decision) => decision.text.split(CLAUSE_BREAK).some((clause) => clauseNaming(clause, ask, login))));
	if (asked.length === 0 || covering.some((decision) => decision === undefined)) return null;
	return { kind: "decision", ids: [...new Set(covering.map((decision) => decision!.id))] };
};

const savedDecisionOf = (value: unknown): SavedDecision[] => {
	if (!isRecord(value) || !isString(value.id) || !isString(value.text) || !isString(value.expiresAt)) return [];
	return [{ id: value.id, text: value.text, expiresAt: value.expiresAt, savedAt: isString(value.savedAt) ? value.savedAt : null, revokedAt: isString(value.revokedAt) ? value.revokedAt : null }];
};

/** The decisions in Safety's decisions action's answer; anything else lists none. */
export const savedDecisionsIn = (answer: unknown): readonly SavedDecision[] =>
	isRecord(answer) && Array.isArray(answer.decisions) ? answer.decisions.flatMap(savedDecisionOf) : [];
