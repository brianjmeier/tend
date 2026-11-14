import { describe, expect, test } from "bun:test";

import type { AgentChoice, AgentFallback } from "tend";

import { ladderRefusalOf, rungLabel, rungRefusal, rungRefusalAt, settingsOf } from "./settings";

const FLASH = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" };
const ladderOf = (rungs: readonly AgentChoice[]): AgentFallback => ({ rungs, rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] } });

describe("Safety's settings", () => {
	test("with no ladder serving it, a reviewer spawns on DeepSeek Flash on pi pinned to tend-prs, and the old reviewer ladder file is only named", () => {
		const settings = settingsOf({ HOME: "/home/brian" });
		expect(settings.reviewerRoute).toEqual({ program: "pi", model: FLASH, account: "tend-prs" });
		expect(settings.legacyLadderPath).toBe("/home/brian/.local/state/tend/safety/reviewers.json");
	});
});

describe("the safety ladder's price ceiling", () => {
	test("each rung's label is derived from its program, account and model", () => {
		expect([
			rungLabel({ program: "claude-code", account: "personal", model: { modelId: "haiku" } }),
			rungLabel({ program: "pi", account: "tend-prs", model: { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" } }),
			rungLabel({ program: "pi", account: "tend-backup", model: FLASH }),
		]).toEqual(["Haiku on Claude Code (personal)", "GPT-5.6 Luna on tend-prs", "DeepSeek Flash on tend-backup"]);
	});

	test("the shipped ladder, DeepSeek Flash on tend-prs then tend-backup, passes; no ladder refuses nothing", () => {
		expect(ladderRefusalOf(ladderOf([{ program: "pi", account: "tend-prs", model: FLASH }, { program: "pi", account: "tend-backup", model: FLASH }]))).toBeNull();
		expect(ladderRefusalOf(null)).toBeNull();
	});

	test("a ladder with a tend-base rung, Claude Code off his subscription, an unpriced pi model or one over the ceiling is refused, with every sentence", () => {
		expect(ladderRefusalOf(ladderOf([
			{ program: "pi", account: "tend-base", model: FLASH },
			{ program: "claude-code", account: "automations", model: { modelId: "haiku" } },
			{ program: "pi", account: "tend-prs", model: { provider: "litellm", modelId: "fireworks/global/kimi-k3" } },
			{ program: "pi", account: "tend-prs", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" } },
			{ program: "pi", account: "tend-prs", model: FLASH },
		]))).toBe([
			"DeepSeek Flash on tend-base runs on tend-base, which Brian keeps for other work: never run Safety on it.",
			"Haiku on Claude Code (automations) runs on Claude Code off Brian's subscription accounts (work, personal): Safety runs it only on those.",
			"fireworks/global/kimi-k3 on tend-prs has no price, and Safety runs only on priced models.",
			"anthropic/us/claude-opus-5-5 on tend-prs has no price, and Safety runs only on priced models.",
		].join(" "));
	});

	test("a Claude Code model Safety does not offer, a pi account other than tend-prs or tend-backup, an unknown program and a rung with no model are refused", () => {
		expect(ladderRefusalOf(ladderOf([
			{ program: "claude-code", account: "work", model: { modelId: "gpt-6" } },
			{ program: "pi", account: "chatgpt", model: FLASH },
			{ program: "codex", account: "work", model: { modelId: "gpt-6" } },
			{ program: "pi", account: "tend-prs" },
		]))).toBe([
			"gpt-6 on Claude Code (work) is not a Claude Code model Safety offers: haiku, sonnet or opus.",
			"DeepSeek Flash on chatgpt runs on chatgpt: Safety runs pi only on tend-prs or tend-backup.",
			"gpt-6 on work runs on codex: Safety runs its reviewers on pi, or on Claude Code with Brian's subscription.",
			"pi on tend-prs names no model, and Safety runs only on priced models.",
		].join(" "));
	});

	test("Claude Code on Brian's subscription is exempt from the price ceiling", () => {
		expect(rungRefusal({ program: "claude-code", account: "work", model: { modelId: "sonnet" }, label: "Sonnet" })).toBeNull();
	});

	test("a pi model priced over $0.50 per million input tokens is refused", () => {
		expect(rungRefusalAt({ "litellm/fireworks/global/deepseek-v4-1-flash": { input: 0.6 } })({ program: "pi", account: "tend-prs", model: FLASH, label: "Flash" })).toBe("Flash costs $0.6 per million input tokens, above Safety's ceiling of $0.5.");
	});
});
