import { describe, expect, test } from "bun:test";

import type { ReviewerFallback } from "./reviewer";
import { checkedRoutes, SAFETY_REVIEWER_ROUTE, SAFETY_STAND_INS, settingsOf, standInRefusal } from "./settings";

const FLASH = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" };

describe("Safety's reviewer routes", () => {
	test("run on pi with tend-prs, then tend-backup, and never on tend-base or Claude Code", () => {
		const settings = settingsOf({ HOME: "/home/brian" });
		const routes = [settings.reviewerRoute!, ...settings.standIns];
		expect(routes.map(({ program, account }) => `${program}/${String(account)}`)).toEqual(["pi/tend-prs", "pi/tend-backup"]);
		expect(routes.every((route) => standInRefusal(route) === null)).toBe(true);
	});

	test("the settings check refuses a stand-in off pi and says why", () => {
		const haiku: ReviewerFallback = { program: "claude-code", account: null, model: { modelId: "claude-haiku-5-5" }, label: "Haiku" };
		expect(() => checkedRoutes(SAFETY_REVIEWER_ROUTE, [...SAFETY_STAND_INS, haiku])).toThrow("Haiku runs on claude-code: Safety's verdict tool reaches its reviewers through pi only");
	});

	test("the settings check refuses tend-base, an unpriced model and one above the price ceiling", () => {
		expect(standInRefusal({ program: "pi", account: "tend-base", model: FLASH, label: "Flash on tend-base" })).toContain("never run Safety on it");
		expect(standInRefusal({ program: "pi", account: "tend-backup", model: { provider: "litellm", modelId: "fireworks/global/kimi-k3" }, label: "Kimi" })).toBe("Kimi has no price, and Safety runs only on priced models.");
	});
});
