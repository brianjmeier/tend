import { expect, test } from "bun:test";

import { GITHUB_READS } from "./lib/github-requests";
import { monitorGuidance } from "./monitor-guidance";

test("the monitor guidance says to run commands as argv without a shell and lists every GitHub read a check may run", () => {
	expect(monitorGuidance).toContain("Run each command as argv, with no shell: `sh -c` is refused.");
	for (const read of GITHUB_READS) expect(monitorGuidance).toContain(`- \`${read}\``);
});
