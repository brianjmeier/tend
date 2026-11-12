import { expect, test } from "bun:test";

import { asksForReviewer, decisionNaming, requestsReviewerByShell, savedDecisionsIn, sourceNaming, sourceWords, withoutReviewerAsk } from "./reviewer-requests";

test("an instruction asking for a reviewer gains the rule; any other instruction reaches the fixer as written", () => {
	expect(withoutReviewerAsk("…then request a human reviewer (REDDITARUN) and report")).toBe("…then request a human reviewer (REDDITARUN) and report\n\nDo not request reviewers; Brian chooses them.");
	for (const words of ["request review from bob", "add alice as reviewer", "run gh pr edit 1 --add-reviewer bob"]) expect(asksForReviewer(words)).toBe(true);
	for (const words of ["address the review comments", "reply to the reviewer's thread", "fix what self-review found"]) expect(withoutReviewerAsk(words)).toBe(words);
	expect(withoutReviewerAsk(null)).toBeNull();
});

test("only GitHub writes that ask for reviewers count, not reads or other edits", () => {
	expect(requestsReviewerByShell("gh pr edit 4098 --add-reviewer REDDITARUN")).toBe(true);
	expect(requestsReviewerByShell("git status && gh api graphql -f query='mutation { requestReviews(input: {}) { clientMutationId } }'")).toBe(true);
	expect(requestsReviewerByShell("gh pr view 4098 --json reviewRequests")).toBe(false);
	expect(requestsReviewerByShell("gh api repos/a/b/pulls/1/requested_reviewers")).toBe(false);
	expect(requestsReviewerByShell("gh pr edit 4098 --title 'reviewer notes'")).toBe(false);
});

test("a source must name every login asked for, matched without @ or case", () => {
	const answer = { kind: "answer", answer: "Request review from Bob", logins: ["Bob"] } as const;
	expect(sourceNaming([answer], ["@bob"])).toEqual(answer);
	expect(sourceNaming([answer], ["bob", "carol"])).toBeNull();
	expect(sourceNaming([], ["bob"])).toBeNull();
});

const NOW = Date.parse("2026-11-11T23:40:00Z");
const DOMKM_ON_4102 = { id: "dec-0c93df69", text: "Brian, 11 Nov, in his session with the Lead:\n(1) \"waive CodeRabbit on #4106\": CodeRabbit's review is waived for #4106; Alan, domkm and both local reviewers still review.\n(2) #4102: silver-mole may request a review from domkm through the Fixers station's requestReview", expiresAt: "2026-11-12T23:30:00Z", savedAt: "2026-11-11T23:32:00Z", revokedAt: null };
const asking = (pr: number, logins: readonly string[], callsign = "silver-mole") => ({ pr, logins, callsign, now: NOW });

test("a saved decision of Brian's naming #4102 and domkm lets domkm be requested on #4102", () => {
	expect(decisionNaming([DOMKM_ON_4102], asking(4102, ["@DomKM"]))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
	expect(sourceWords({ kind: "decision", ids: ["dec-0c93df69"] })).toBe("Brian's saved decision dec-0c93df69");
});

test("a decision covers only the PR and reviewer it names together", () => {
	expect(decisionNaming([DOMKM_ON_4102], asking(4102, ["alanpog"]))).toBeNull();
	expect(decisionNaming([DOMKM_ON_4102], asking(4102, ["domkm", "alanpog"]))).toBeNull();
	expect(decisionNaming([DOMKM_ON_4102], asking(4106, ["domkm"]))).toBeNull();
	expect(decisionNaming([DOMKM_ON_4102], asking(410, ["domkm"]))).toBeNull();
});

test("an expired, revoked or unsaved decision covers nothing", () => {
	expect(decisionNaming([{ ...DOMKM_ON_4102, expiresAt: "2026-11-11T23:39:00Z" }], asking(4102, ["domkm"]))).toBeNull();
	expect(decisionNaming([{ ...DOMKM_ON_4102, revokedAt: "2026-11-11T23:35:00Z" }], asking(4102, ["domkm"]))).toBeNull();
	expect(decisionNaming([{ ...DOMKM_ON_4102, savedAt: null }], asking(4102, ["domkm"]))).toBeNull();
});

test("a decision that names a session covers only that session's request", () => {
	expect(decisionNaming([DOMKM_ON_4102], asking(4102, ["domkm"], "warm-toucan"))).toBeNull();
	const anyone = { ...DOMKM_ON_4102, text: "#4106: request reviews from alanpog and domkm." };
	expect(decisionNaming([anyone], asking(4106, ["alanpog", "domkm"], "warm-toucan"))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
});

test("Safety's decisions answer is read as saved decisions, and an answer of another shape lists none", () => {
	const listed = { id: "dec-0c93df69", text: "#4102: request domkm", expiresAt: "2026-11-12T23:30:00Z", scope: "everyone", savedAt: "2026-11-11T23:32:00Z" };
	expect(savedDecisionsIn({ decisions: [listed, { id: 3 }] })).toEqual([{ id: "dec-0c93df69", text: "#4102: request domkm", expiresAt: "2026-11-12T23:30:00Z", savedAt: "2026-11-11T23:32:00Z", revokedAt: null }]);
	expect(savedDecisionsIn({ refused: "no" })).toEqual([]);
	expect(savedDecisionsIn(null)).toEqual([]);
});
