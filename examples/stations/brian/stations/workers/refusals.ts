import { messageOf } from "./lib/errors";

export type Refusal<T> = { readonly item: T; readonly reason: string };

export const refusalsOf = async <T>(items: readonly T[], press: (item: T) => Promise<unknown>): Promise<Refusal<T>[]> => {
	const refused: Refusal<T>[] = [];
	for (const item of items) {
		try { await press(item); }
		catch (error) { refused.push({ item, reason: messageOf(error) }); }
	}
	return refused;
};

export const bannerOf = (reasons: readonly string[]): string | null => (reasons.length ? reasons.join("; ") : null);
