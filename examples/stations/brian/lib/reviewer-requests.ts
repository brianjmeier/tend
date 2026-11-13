/** Where a reviewer request comes from: Brian's own press, his answer to a ladder question, his reviewer rule, his words in the asking session's own conversation, his saved decision, or else the agent that asked. */
export type ReviewerSource =
	| { kind: "press" }
	| { kind: "agent"; callsign: string }
	| { kind: "answer"; answer: string; logins: readonly string[] }
	| { kind: "rule"; logins: readonly string[] }
	| { kind: "words"; callsign: string; quote: string }
	| { kind: "decision"; ids: readonly string[] };

export const REQUEST_REVIEWERS_BY_TOOL = "Request reviewers with actions.fixers.requestReview, so the request is recorded.";

const WORDS_VERDICT = /^Brian, in words to (\S+): “([\s\S]*)”$/;

/** Safety's allow when Brian's own words in the calling session say it; Fixers reads it back as his. */
export const wordsVerdict = (callsign: string, quote: string): string => sourceWords({ kind: "words", callsign, quote });

export const wordsSourceOf = (checked: string | null): Extract<ReviewerSource, { kind: "words" }> | null => {
	const match = checked === null ? null : WORDS_VERDICT.exec(checked);
	return match === null ? null : { kind: "words", callsign: match[1]!, quote: match[2]! };
};

export const REQUEST_REVIEWERS_LINE = "Request reviewers with actions.fixers.requestReview when a PR is ready for them; the reviewer rule and saved decisions name the usual reviewers.";

export const loginKey = (login: string): string => login.trim().replace(/^@/, "").toLowerCase();

const SOURCE_WORDS: { readonly [K in ReviewerSource["kind"]]: (source: Extract<ReviewerSource, { kind: K }>) => string } = {
	press: () => "Brian's own press",
	agent: (source) => `requested by ${source.callsign}`,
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
