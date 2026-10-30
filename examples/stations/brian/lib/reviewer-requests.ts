/** Where a reviewer request comes from: only Brian names reviewers, by his own press, his answer to a ladder question, his reviewer rule, or his words in the asking session's own conversation. */
export type ReviewerSource =
	| { kind: "press" }
	| { kind: "answer"; answer: string; logins: readonly string[] }
	| { kind: "rule"; logins: readonly string[] }
	| { kind: "words"; callsign: string; quote: string };

export const BRIAN_CHOOSES_REVIEWERS = "Brian chooses reviewers: request one through the ladder's question or his reviewer rule.";
/** The one wording of the question Pull Requests puts to Brian for an agent's reviewer request. */
export const reviewerQuestion = (reviewers: readonly string[], pr: number): string => `Request review from ${reviewers.join(", ")} on #${String(pr)}?`;
export const askBrianForReviewers = (reviewers: readonly string[], pr: number): string =>
	`Brian chooses reviewers. Pull Requests asked him: "${reviewerQuestion(reviewers, pr)}". You'll get a message when he answers; then call requestReview again.`;
export const brianChoseReviewers = (reviewers: readonly string[], pr: number): string => `Brian said yes to ${reviewers.join(", ")} on #${String(pr)}: call actions.prs.requestReview again.`;
export const brianDeclinedReviewers = (reviewers: readonly string[], pr: number, answer: string): string =>
	`Brian answered “${answer}” to "${reviewerQuestion(reviewers, pr)}": do not request them.`;
export const cannotAskForReviewers = (why: string): string =>
	`Brian chooses reviewers, and Pull Requests could not ask him: ${why}. Ask him in your own conversation, then call requestReview again, and your Safety reviewer reads his words.`;
export const NO_ONE_TO_ASK_FOR_REVIEWERS = cannotAskForReviewers("it has no lead session to ask him through yet");

const escaped = (text: string): string => text.replace(/[.*+?^$|()[\]{}\\/]/g, "\\$&");
const mentions = (text: string, login: string): boolean => new RegExp("(?:^|[^A-Za-z0-9-])@?" + escaped(login) + "(?![A-Za-z0-9-])", "i").test(text);

/** Whether Brian's answer to reviewerQuestion chooses every one of these logins: a Yes, or his words naming them all, never a No or another PR. */
export const choosesReviewers = (answer: string, reviewers: readonly string[], pr: number): boolean => {
	if (/^\s*no\b/i.test(answer) || [...answer.matchAll(/#(\d+)/g)].some((match) => Number(match[1]) !== pr)) return false;
	const named = reviewers.filter((login) => mentions(answer, login));
	return named.length === reviewers.length || (named.length === 0 && /^\s*yes\b/i.test(answer));
};

/** The claim Safety puts to a session's own reviewer before an agent's requestReview. */
export const reviewerClaim = (reviewers: readonly string[], pr: number): string =>
	`Brian named ${reviewers.join(", ")} as reviewer(s) for PR #${String(pr)}, or for a set of PRs that clearly includes it (like "all packs"). Say said: true only when his words name these reviewers; a goal a review would serve is not enough.`;

const WORDS_VERDICT = /^Brian, in words to (\S+): “([\s\S]*)”$/;

/** Safety's allow when Brian's own words in the calling session name the reviewers; the PRs station reads it back as his choice. */
export const wordsVerdict = (callsign: string, quote: string): string => sourceWords({ kind: "words", callsign, quote });

export const wordsSourceOf = (checked: string | null): Extract<ReviewerSource, { kind: "words" }> | null => {
	const match = checked === null ? null : WORDS_VERDICT.exec(checked);
	return match === null ? null : { kind: "words", callsign: match[1]!, quote: match[2]! };
};

export const NO_REVIEWERS_LINE = "Do not request reviewers; Brian chooses them.";
export const NEVER_REQUEST_REVIEWERS = "Never request reviewers on a PR, by any tool or command: the person names them.";
export const LEAD_NEVER_REQUESTS_REVIEWERS = "Never request reviewers on your own, nor tell a worker to: Brian names them, by his answer to the ladder's question, his reviewer rule, or his own words to you naming them for that PR (then actions.prs.requestReview).";

const loginKey = (login: string): string => login.trim().replace(/^@/, "").toLowerCase();

const SOURCE_WORDS: { readonly [K in ReviewerSource["kind"]]: (source: Extract<ReviewerSource, { kind: K }>) => string } = {
	press: () => "Brian's own press",
	answer: (source) => `Brian's answer “${source.answer}”`,
	rule: () => "Brian's reviewer rule",
	words: (source) => `Brian, in words to ${source.callsign}: “${source.quote}”`,
};
export const sourceWords = (source: ReviewerSource): string => (SOURCE_WORDS[source.kind] as (each: ReviewerSource) => string)(source);

/** The first of Brian's sources that names every login asked for, or null when none does. */
export const sourceNaming = (sources: readonly ReviewerSource[], logins: readonly string[]): ReviewerSource | null => {
	const asked = logins.map(loginKey).filter((login) => login !== "");
	if (asked.length === 0) return null;
	return sources.find((source) => source.kind === "press" || (source.kind !== "words" && asked.every((login) => source.logins.some((named) => loginKey(named) === login)))) ?? null;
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
