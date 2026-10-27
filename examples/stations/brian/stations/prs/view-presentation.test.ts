import { describe, expect, test } from "bun:test";

import { VERB } from "./view-presentation";

describe("the rebase verb", () => {
	test("names a stacked base by its PR number and main by name, keeping its input", () => {
		const stacked = VERB.rebase({ number: 3581, base: "brian/the-4293-rls-documents-pl-pipeline-register-documents-and-replace", stackedOn: 3580 });
		expect(stacked.label).toBe("Rebase onto #3580");
		expect(stacked.input).toEqual({ pr: 3581 });
		expect(VERB.rebase({ number: 3582, base: "main", stackedOn: null }).label).toBe("Rebase onto main");
	});
});
