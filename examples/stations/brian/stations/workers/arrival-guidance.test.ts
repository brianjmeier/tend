import { describe, expect, test } from "bun:test";

import { arrivalBrief } from "./arrival-guidance";

describe("what a fixer moved in from Pull Requests hears", () => {
	const brief = arrivalBrief({ workers: "workers", prs: "prs" }, "Fix PR #7 — red CI on the retry loop");

	test("it is a Worker now: no more PR reports, done and babysit are its words, and it says where the work stands", () => {
		expect(brief).toContain("You are a frontline Worker now");
		expect(brief).toContain("Pull Requests had you on: Fix PR #7 — red CI on the retry loop");
		expect(brief).toContain("do not call `actions.prs.report` again");
		expect(brief).toContain("`actions.workers.done`");
		expect(brief).toContain("`actions.workers.babysit`");
		expect(brief).toContain("then end your turn and wait for the person");
	});

	test("with no goal on record, the goal line is left out", () => {
		expect(arrivalBrief({ workers: "workers", prs: "prs" }, " ")).not.toContain("Pull Requests had you on");
	});
});
