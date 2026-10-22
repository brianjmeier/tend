import { expect, test } from "bun:test";

import { LANDING_JUDGMENT } from "./landing-judgment";

test("posting a requested review, notifying its author or requesting changes is never a reason to hold that review", () => {
	expect(LANDING_JUDGMENT).toContain("Posting a requested review, notifying its author, or blocking a PR with REQUEST_CHANGES is never a reason to hold that review");
	expect(LANDING_JUDGMENT).not.toContain("It posts where a person is notified or blocked");
});
