import { describe, expect, test } from "bun:test";

import type { ReviewerFallback } from "./reviewer";
import type { ReviewerStep } from "./ladder";
import { checkedRoutes, SAFETY_LADDER, SAFETY_REVIEWER_PRESETS, SAFETY_REVIEWER_ROUTE, SAFETY_STAND_INS, settingsOf, standInRefusal, standInRefusalAt } from "./settings";

const FLASH = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" };
const routeOf = (step: ReviewerStep) => SAFETY_LADDER.routesOf([step]).route;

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
		expect(settings.ladder.presets.map(({ id, label }) => ({ id, label }))).toEqual([
			{ id: "pi", label: "DeepSeek Flash, then GPT-5.6 Luna, on pi (tend-prs, then tend-backup)" },
			{ id: "claude-code-haiku", label: "Haiku on Claude Code · subscription, then DeepSeek Flash and GPT-5.6 Luna on pi" },
			{ id: "claude-code-sonnet", label: "Sonnet on Claude Code · subscription, then DeepSeek Flash and GPT-5.6 Luna on pi" },
		]);
		expect(settings.ladder.routesOf(settings.ladder.presets[0]!.steps)).toEqual({ route: settings.reviewerRoute!, standIns: settings.standIns });
		const haiku = SAFETY_LADDER.routesOf(SAFETY_REVIEWER_PRESETS[1]!.steps);
		expect([haiku.route, ...haiku.standIns].map(({ program, account, model }) => `${program}/${String(account)}/${model.modelId}`)).toEqual([
			"claude-code/work/haiku", "claude-code/personal/haiku", "pi/tend-prs/fireworks/global/deepseek-v4-1-flash", "pi/tend-backup/fireworks/global/deepseek-v4-1-flash",
			"pi/tend-prs/openai/us/gpt-5.6-luna", "pi/tend-backup/openai/us/gpt-5.6-luna",
		]);
		expect(SAFETY_REVIEWER_PRESETS.flatMap((preset) => preset.steps).map(routeOf).every((route) => standInRefusal(route) === null && route.account !== "tend-base")).toBe(true);
		expect(standInRefusal({ program: "pi", account: "tend-prs", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" }, label: "Opus 5.5" })).toBe("Opus 5.5 has no price, and Safety runs only on priced models.");
		expect(settings.choicePath).toBe("/home/brian/.local/state/tend/safety/reviewers.json");
	});

	test("the settings check refuses tend-base, an unpriced model and one above the price ceiling", () => {
		expect(standInRefusal({ program: "pi", account: "tend-base", model: FLASH, label: "Flash on tend-base" })).toContain("never run Safety on it");
		expect(standInRefusal({ program: "pi", account: "tend-backup", model: { provider: "litellm", modelId: "fireworks/global/kimi-k3" }, label: "Kimi" })).toBe("Kimi has no price, and Safety runs only on priced models.");
	});

	test("every choice reaches a model on another upstream than its first route's, and the settings check takes them all", () => {
		const upstreamOf = (route: ReviewerFallback): string => `${route.program}/${"provider" in route.model ? route.model.provider : ""}/${route.model.modelId.split("/")[0]!}`;
		for (const choice of SAFETY_REVIEWER_PRESETS.map((preset) => SAFETY_LADDER.routesOf(preset.steps))) {
			expect(choice.standIns.some((standIn) => upstreamOf(standIn) !== upstreamOf(choice.route))).toBe(true);
			expect(choice.standIns.some((standIn) => standIn.program === "pi" && standIn.model.modelId === "openai/us/gpt-5.6-luna")).toBe(true);
			expect(() => checkedRoutes(choice.route, choice.standIns)).not.toThrow();
			expect([choice.route, ...choice.standIns].some((route) => route.account === "tend-base")).toBe(false);
		}
		expect(SAFETY_LADDER.routesOf(SAFETY_REVIEWER_PRESETS[0]!.steps).route.model.modelId).toBe("fireworks/global/deepseek-v4-1-flash");
	});
});

describe("Brian's reviewer ladder", () => {
	const step = (program: string, account: string, model: string): ReviewerStep => ({ program, account, model });
	const FLASH_KEY = "litellm/fireworks/global/deepseek-v4-1-flash";

	test("each step's label is derived from its program, account and model", () => {
		expect([step("claude-code", "personal", "haiku"), step("pi", "tend-prs", "litellm/openai/us/gpt-5.6-luna")].map(SAFETY_LADDER.labelOf)).toEqual(["Haiku on Claude Code (personal)", "GPT-5.6 Luna on tend-prs"]);
	});

	test("a ladder with a tend-base step, Claude Code off his subscription, an unpriced pi model or one over the ceiling is refused, with every sentence", () => {
		const refusals = SAFETY_LADDER.refusals([
			step("pi", "tend-base", FLASH_KEY),
			step("claude-code", "automations", "haiku"),
			step("pi", "tend-prs", "litellm/fireworks/global/kimi-k3"),
			step("pi", "tend-prs", "litellm/anthropic/us/claude-opus-5-5"),
			step("pi", "tend-prs", FLASH_KEY),
		]);
		expect(refusals).toEqual([
			"DeepSeek Flash on tend-base runs on tend-base, which Brian keeps for other work: never run Safety on it.",
			"Haiku on Claude Code (automations) runs on Claude Code off Brian's subscription accounts (work, personal): Safety runs it only on those.",
			"fireworks/global/kimi-k3 on tend-prs has no price, and Safety runs only on priced models.",
			"anthropic/us/claude-opus-5-5 on tend-prs has no price, and Safety runs only on priced models.",
		]);
	});

	test("a pi model priced over $0.50 per million input tokens is refused", () => {
		expect(standInRefusalAt({ "litellm/fireworks/global/deepseek-v4-1-flash": { input: 0.6 } })({ program: "pi", account: "tend-prs", model: { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" }, label: "Flash" })).toBe("Flash costs $0.6 per million input tokens, above Safety's ceiling of $0.5.");
	});

	test("an empty ladder is refused", () => {
		expect(SAFETY_LADDER.refusals([])).toEqual(["Safety needs at least one reviewer step, or no one reviews its checks."]);
	});

	test("each program offers only accounts and models the ladder accepts, and never tend-base", () => {
		expect(SAFETY_LADDER.offers.map(({ program, accounts, models }) => ({ program: program.value, accounts: accounts.map((each) => each.value), models: models.map((each) => each.label) }))).toEqual([
			{ program: "pi", accounts: ["tend-prs", "tend-backup"], models: ["GPT-5.6 Luna", "DeepSeek Flash"] },
			{ program: "claude-code", accounts: ["work", "personal"], models: ["Haiku", "Sonnet", "Opus"] },
		]);
		for (const offer of SAFETY_LADDER.offers) {
			for (const account of offer.accounts) for (const model of offer.models) expect(SAFETY_LADDER.refusals([step(offer.program.value, account.value, model.value)])).toEqual([]);
		}
	});

	test("a Claude Code model Safety does not offer, a pi account other than tend-prs or tend-backup, and an unknown program are refused", () => {
		expect(SAFETY_LADDER.refusals([step("claude-code", "work", "gpt-6"), step("pi", "chatgpt", FLASH_KEY), step("codex", "work", "gpt-6")])).toEqual([
			"gpt-6 on Claude Code (work) is not a Claude Code model Safety offers: haiku, sonnet or opus.",
			"DeepSeek Flash on chatgpt runs on chatgpt: Safety runs pi only on tend-prs or tend-backup.",
			"gpt-6 on work runs on codex: Safety runs its reviewers on pi, or on Claude Code with Brian's subscription.",
		]);
	});
});
