export const bannerOf = (reasons: readonly string[]): string | null => (reasons.length ? reasons.join("; ") : null);
