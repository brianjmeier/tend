import type { GatedCallKind, PermissionCheck } from "tend";

import { TIERS, type Rules, type TierName } from "./rules";

export type RuleList = { kind: GatedCallKind; tier: TierName; patterns: readonly string[] };
export type SafetyDraw = { checks: readonly PermissionCheck[]; rules: readonly RuleList[]; rulesPath: string };

export const drawOf = (checks: readonly PermissionCheck[], rules: Rules, rulesPath: string): SafetyDraw => ({
	checks,
	rules: (Object.keys(rules) as GatedCallKind[]).flatMap((kind) => TIERS.map((tier) => ({ kind, tier, patterns: rules[kind][tier] }))),
	rulesPath,
});
