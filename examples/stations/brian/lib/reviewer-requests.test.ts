import { expect, test } from "bun:test";

import { requestsReviewerByShell, sourceNaming, sourceWords } from "./reviewer-requests";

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
