import type { GatedCallKind, PermissionCheck } from "tend";

import type { DecisionsDraw } from "./decisions";
import { HEALTH_WINDOW_MS, type ReviewerHealth } from "./reviewer";
import type { Rules } from "./rules";
import { TIERS, type TierName } from "./tiers";

export type RuleList = { kind: GatedCallKind; tier: TierName; patterns: readonly string[] };
export type SafetyHealth = { lastVerdictAt: string | null; answered: number; unavailable: number; route: string | null };
export type ReviewersDraw = { chosen: string; options: readonly { value: string; label: string }[] };
export type SafetyDraw = { checks: readonly PermissionCheck[]; rules: readonly RuleList[]; rulesPath: string; alert: string | null; back: string | null; decisions: DecisionsDraw; reviewers: ReviewersDraw | null; health: SafetyHealth };

export const healthOf = (reviewer: ReviewerHealth, checks: readonly PermissionCheck[], now: number): SafetyHealth => ({
	...reviewer,
	unavailable: checks.filter((check) => check.verdict === "unavailable" && Date.parse(check.at) >= now - HEALTH_WINDOW_MS).length,
});

export const drawOf = (checks: readonly PermissionCheck[], rules: Rules, rulesPath: string, alert: string | null, back: string | null, decisions: DecisionsDraw, reviewers: ReviewersDraw | null, health: SafetyHealth): SafetyDraw => ({
	checks,
	rules: (Object.keys(rules) as GatedCallKind[]).flatMap((kind) => TIERS.map((tier) => ({ kind, tier, patterns: rules[kind][tier] }))),
	rulesPath,
	alert,
	back,
	decisions,
	reviewers,
	health,
});
