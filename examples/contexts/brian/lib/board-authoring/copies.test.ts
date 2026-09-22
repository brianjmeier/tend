import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const published = join(import.meta.dir, "../../../../board-authoring");

/* These helpers are owned source, copied rather than imported, so nothing at
   runtime keeps them in step. This does. */
test.each(["mermaid-flowchart.ts", "flowchart-revision.ts", "relative-placement.ts"])(
	"%s is byte-identical to the published helper",
	(helper) => {
		expect(readFileSync(join(import.meta.dir, helper))).toEqual(readFileSync(join(published, helper)));
	},
);
