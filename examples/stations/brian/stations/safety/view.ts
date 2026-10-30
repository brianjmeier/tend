import type { GatedCallKind, PermissionCheck } from "tend";

import type { Rules } from "./rules";
import { TIERS, type TierName } from "./tiers";

export type RuleList = { kind: GatedCallKind; tier: TierName; patterns: readonly string[] };
export type SafetyDraw = { checks: readonly PermissionCheck[]; rules: readonly RuleList[]; rulesPath: string; alert: string | null; back: string | null };

export const drawOf = (checks: readonly PermissionCheck[], rules: Rules, rulesPath: string, alert: string | null, back: string | null): SafetyDraw => ({
	checks,
	rules: (Object.keys(rules) as GatedCallKind[]).flatMap((kind) => TIERS.map((tier) => ({ kind, tier, patterns: rules[kind][tier] }))),
	rulesPath,
	alert,
	back,
});
