import { describe, expect, test } from "bun:test";

import { arrivalBrief } from "./arrival-guidance";
import { prGuidance } from "./pr-guidance";

describe("what a fixer moved in from Pull Requests hears", () => {
	const brief = arrivalBrief({ workers: "workers", prs: "prs" }, "Fix PR #7 — red CI on the retry loop");

	test("it is a Worker now: no more PR reports, it hands the PR back when done unless a question blocks it, and it says where the work stands", () => {
		expect(brief).toContain("You are a frontline Worker now");
		expect(brief).toContain("Pull Requests had you on: Fix PR #7 — red CI on the retry loop");
		expect(brief).toContain("do not call `actions.prs.report` again");
		expect(brief).toContain("When the work is done, hand the PR back with `actions.workers.to-prs` `{pr, summary, body}`");
		expect(brief).toContain("`summary` tells the PR's reviewers in a few sentences what changed since it went to Workers");
		expect(brief).toContain("`body` is the full updated PR description, checked against the final diff");
		expect(brief).toContain("Only when a question the person must answer blocks the work");
		expect(brief).not.toContain("end your turn and wait for the person");
	});

	test("with no goal on record, the goal line is left out", () => {
		expect(arrivalBrief({ workers: "workers", prs: "prs" }, " ")).not.toContain("Pull Requests had you on");
	});

	test("the Worker's PR guidance agrees: done is the only hand-off the agent makes", () => {
		expect(prGuidance).toContain("When your PR is open, call `done`; PRs takes the PR from there.");
		expect(prGuidance).not.toContain("to-prs");
	});
});
