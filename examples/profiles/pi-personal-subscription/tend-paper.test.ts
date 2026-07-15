import { expect, test } from "bun:test";

import theme from "./tend-paper.json";

test("Tend's Pi theme leaves every tool call background transparent", () => {
	expect(theme.name).toBe("tend-paper");
	expect(theme.colors.toolPendingBg).toBe("");
	expect(theme.colors.toolSuccessBg).toBe("");
	expect(theme.colors.toolErrorBg).toBe("");
});
