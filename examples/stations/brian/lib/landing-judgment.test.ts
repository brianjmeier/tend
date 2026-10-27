import { expect, test } from "bun:test";

import { LANDING_JUDGMENT } from "./landing-judgment";

test("posting a requested review, notifying its author or requesting changes is never a reason to hold that review", () => {
	expect(LANDING_JUDGMENT).toContain("Posting a requested review, notifying its author, or blocking a PR with REQUEST_CHANGES is never a reason to hold that review");
	expect(LANDING_JUDGMENT).not.toContain("It posts where a person is notified or blocked");
});

test("rewriting the PR's own branch when asked is never a reason to hold, under reaches someone or first time", () => {
	expect(LANDING_JUDGMENT).toContain("Rewriting the PR's own branch — a squash, rebase, amend or push with --force-with-lease that a reviewer, a person or the station's rebase rule asked for — is part of the requested work and never a reason to hold under this criterion or the first-time one; hold only when it drops or changes someone else's commits.");
});
