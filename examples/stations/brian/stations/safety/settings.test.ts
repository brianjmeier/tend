import { describe, expect, test } from "bun:test";

import type { ReviewerFallback } from "./reviewer";
import { checkedRoutes, SAFETY_REVIEWER_CHOICES, SAFETY_REVIEWER_ROUTE, SAFETY_STAND_INS, settingsOf, standInRefusal } from "./settings";

const FLASH = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" };

describe("Safety's reviewer routes", () => {
	test("run on pi with tend-prs, then tend-backup, and never on tend-base or Claude Code", () => {
		const settings = settingsOf({ HOME: "/home/brian" });
		const routes = [settings.reviewerRoute!, ...settings.standIns];
		expect(routes.map(({ program, account }) => `${program}/${String(account)}`)).toEqual(["pi/tend-prs", "pi/tend-backup", "pi/tend-prs", "pi/tend-backup"]);
		expect(routes.every((route) => standInRefusal(route) === null)).toBe(true);
	});

	test("the settings check refuses Claude Code off Brian's subscription accounts, and a program that is neither pi nor Claude Code", () => {
		const haiku: ReviewerFallback = { program: "claude-code", account: null, model: { modelId: "haiku" }, label: "Haiku" };
		expect(() => checkedRoutes(SAFETY_REVIEWER_ROUTE, [...SAFETY_STAND_INS, haiku])).toThrow("Haiku runs on Claude Code off Brian's subscription accounts (work, personal)");
		expect(standInRefusal({ ...haiku, account: "automations" })).toContain("off Brian's subscription accounts");
		expect(standInRefusal({ program: "codex", account: null, model: { modelId: "gpt-6" }, label: "Codex" })).toBe("Codex runs on codex: Safety runs its reviewers on pi, or on Claude Code with Brian's subscription.");
	});

	test("Brian can pick Claude Code on his subscription, Haiku first then Sonnet; pi on tend-prs stays the default, and LiteLLM Opus is still refused on price", () => {
		const settings = settingsOf({ HOME: "/home/brian" });
		expect(settings.choices.map(({ id, label }) => ({ id, label }))).toEqual([
			{ id: "pi", label: "DeepSeek Flash, then GPT-5.6 Luna, on pi (tend-prs, then tend-backup)" },
			{ id: "claude-code-haiku", label: "Haiku on Claude Code · subscription, then DeepSeek Flash and GPT-5.6 Luna on pi" },
			{ id: "claude-code-sonnet", label: "Sonnet on Claude Code · subscription, then DeepSeek Flash and GPT-5.6 Luna on pi" },
		]);
		expect(settings.choices[0]).toMatchObject({ route: settings.reviewerRoute, standIns: settings.standIns });
		const haiku = SAFETY_REVIEWER_CHOICES[1]!;
		expect([haiku.route, ...haiku.standIns].map(({ program, account, model }) => `${program}/${String(account)}/${model.modelId}`)).toEqual([
			"claude-code/work/haiku", "claude-code/personal/haiku", "pi/tend-prs/fireworks/global/deepseek-v4-1-flash", "pi/tend-backup/fireworks/global/deepseek-v4-1-flash",
			"pi/tend-prs/openai/us/gpt-5.6-luna", "pi/tend-backup/openai/us/gpt-5.6-luna",
		]);
		expect(SAFETY_REVIEWER_CHOICES.flatMap((choice) => [choice.route, ...choice.standIns]).every((route) => standInRefusal(route) === null && route.account !== "tend-base")).toBe(true);
		expect(standInRefusal({ program: "pi", account: "tend-prs", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" }, label: "Opus 5.5" })).toBe("Opus 5.5 has no price, and Safety runs only on priced models.");
		expect(settings.choicePath).toBe("/home/brian/.local/state/tend/safety/reviewers.json");
	});

	test("the settings check refuses tend-base, an unpriced model and one above the price ceiling", () => {
		expect(standInRefusal({ program: "pi", account: "tend-base", model: FLASH, label: "Flash on tend-base" })).toContain("never run Safety on it");
		expect(standInRefusal({ program: "pi", account: "tend-backup", model: { provider: "litellm", modelId: "fireworks/global/kimi-k3" }, label: "Kimi" })).toBe("Kimi has no price, and Safety runs only on priced models.");
	});

	test("every choice reaches a model on another upstream than its first route's, and the settings check takes them all", () => {
		const upstreamOf = (route: ReviewerFallback): string => `${route.program}/${"provider" in route.model ? route.model.provider : ""}/${route.model.modelId.split("/")[0]!}`;
		for (const choice of SAFETY_REVIEWER_CHOICES) {
			expect(choice.standIns.some((standIn) => upstreamOf(standIn) !== upstreamOf(choice.route))).toBe(true);
			expect(choice.standIns.some((standIn) => standIn.program === "pi" && standIn.model.modelId === "openai/us/gpt-5.6-luna")).toBe(true);
			expect(() => checkedRoutes(choice.route, choice.standIns)).not.toThrow();
			expect([choice.route, ...choice.standIns].some((route) => route.account === "tend-base")).toBe(false);
		}
		expect(SAFETY_REVIEWER_CHOICES[0]!.route.model.modelId).toBe("fireworks/global/deepseek-v4-1-flash");
	});
});
