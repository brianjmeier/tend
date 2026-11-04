import { expect, test } from "bun:test";

import { prAgentsOf } from "./side";

test("automated PR sessions run pi on the ChatGPT subscription home first and on the automations key tag as its fallback, never on pi's own sign-in", () => {
	const fence = prAgentsOf("workers");
	expect(fence.programs).toEqual(["pi"]);
	expect(fence.credentials).toEqual({ pi: ["home", "tag"] });
	expect(fence.credentials?.pi).not.toContain("own");
});

test("the lead seat may run Claude Code, on the ladder the setup names", () => {
	const seat = prAgentsOf("attended").seats!.lead!;
	expect(seat.ladder).toBe("attended");
	expect(seat.fence.programs).toEqual(["claude-code", "pi"]);
	expect(seat.fence.credentials).toEqual({ "claude-code": ["home", "own"], pi: ["home", "tag"] });
});
