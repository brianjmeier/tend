import { describe, expect, test } from "bun:test";

import { arrivalBrief } from "./arrival-guidance";
import { prGuidance } from "./pr-guidance";

describe("what a fixer moved in from Pull Requests hears", () => {
	const brief = arrivalBrief({ workers: "workers", prs: "prs" }, "Fix PR #7 — red CI on the retry loop");

	test("it is a Worker now: no more PR reports, it hands the PR back when done unless a question blocks it, and it says where the work stands", () => {
		expect(brief).toContain("You are a frontline Worker now");
		expect(brief).toContain("Pull Requests had you on: Fix PR #7 — red CI on the retry loop");
		expect(brief).toContain("do not call `actions.prs.report` again");
		expect(brief).toContain("`actions.workers.to-prs`");
		expect(brief).toContain("When the work is done, hand the PR back to Pull Requests");
		expect(brief).toContain("Only when a question the person must answer blocks the work");
		expect(brief).not.toContain("end your turn and wait for the person");
	});

	test("with no goal on record, the goal line is left out", () => {
		expect(arrivalBrief({ workers: "workers", prs: "prs" }, " ")).not.toContain("Pull Requests had you on");
	});

	test("the Worker's PR guidance agrees: a fixer moved here hands its PR back rather than waiting on the person", () => {
		expect(prGuidance).toContain("or you were moved\nhere from Pull Requests to finish its fix, call the Workers `to-prs` action");
	});
});
