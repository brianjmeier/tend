/** Where a reviewer request comes from: only Brian names reviewers, by his own press, his answer to a ladder question, or his reviewer rule. */
export type ReviewerSource =
	| { kind: "press" }
	| { kind: "answer"; answer: string; logins: readonly string[] }
	| { kind: "rule"; logins: readonly string[] };

export const BRIAN_CHOOSES_REVIEWERS = "Brian chooses reviewers: request one through the ladder's question or his reviewer rule.";
export const NO_REVIEWERS_LINE = "Do not request reviewers; Brian chooses them.";
export const NEVER_REQUEST_REVIEWERS = "Never request reviewers on a PR, by any tool or command: the person names them.";
export const LEAD_NEVER_REQUESTS_REVIEWERS = "Never request reviewers, nor tell a worker to: Brian names them, by his answer to the ladder's question or his reviewer rule.";

const loginKey = (login: string): string => login.trim().replace(/^@/, "").toLowerCase();

const SOURCE_WORDS: { readonly [K in ReviewerSource["kind"]]: (source: Extract<ReviewerSource, { kind: K }>) => string } = {
	press: () => "Brian's own press",
	answer: (source) => `Brian's answer “${source.answer}”`,
	rule: () => "Brian's reviewer rule",
};
export const sourceWords = (source: ReviewerSource): string => (SOURCE_WORDS[source.kind] as (each: ReviewerSource) => string)(source);

/** The first of Brian's sources that names every login asked for, or null when none does. */
export const sourceNaming = (sources: readonly ReviewerSource[], logins: readonly string[]): ReviewerSource | null => {
	const asked = logins.map(loginKey).filter((login) => login !== "");
	if (asked.length === 0) return null;
	return sources.find((source) => source.kind === "press" || asked.every((login) => source.logins.some((named) => loginKey(named) === login))) ?? null;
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
