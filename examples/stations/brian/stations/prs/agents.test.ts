import { expect, test } from "bun:test";

import { PRS_AGENTS } from "./station";

test("PRs runs pi on the ChatGPT subscription home first and on the automations key tag as its fallback, never on pi's own sign-in", () => {
	expect(PRS_AGENTS).toEqual({ programs: ["pi"], credentials: { pi: ["home", "tag"] } });
	expect(PRS_AGENTS.credentials?.pi).not.toContain("own");
});
