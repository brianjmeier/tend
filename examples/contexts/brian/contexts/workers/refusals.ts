import { messageOf } from "./lib/errors";

/** One press refused, and why. */
export type Refusal<T> = { readonly item: T; readonly reason: string };

/** Each item pressed in turn, one refusal at a time never stopping the rest: the refused items with their reasons. */
export const refusalsOf = async <T>(items: readonly T[], press: (item: T) => Promise<unknown>): Promise<Refusal<T>[]> => {
	const refused: Refusal<T>[] = [];
	for (const item of items) {
		try { await press(item); }
		catch (error) { refused.push({ item, reason: messageOf(error) }); }
	}
	return refused;
};

/** The page's banner over a batch: every reason in one line, or nothing to say. */
export const bannerOf = (reasons: readonly string[]): string | null => (reasons.length ? reasons.join("; ") : null);
