export const TIERS = ["allow", "deny", "check", "denyAbsolute"] as const;
export type TierName = (typeof TIERS)[number];
