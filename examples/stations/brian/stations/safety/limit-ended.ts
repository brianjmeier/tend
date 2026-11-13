import type { ConversationTranscriptRow } from "tend";

/** Tend's own recognizer for a provider's limit words: the plain kind of limit, or undefined when the text names none. */
export type LimitKindOf = (text: string) => string | undefined;

/** A reviewer's turn a usage limit ended: the kind of limit, and when it resets, or null when nothing said. */
export type LimitEnd = { kind: string; until: number | null };

export const LIMIT_DEFAULT_WAIT_MS = 60 * 60_000;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_WORDS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const RESET = /\bresets\s+(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(UTC\)/i;
const DAY_MS = 24 * 60 * 60_000;

/** When the limit's own words say it resets, at or after `now`; null when they name no UTC time. */
export const resetAtOf = (text: string, now: number): number | null => {
	const found = RESET.exec(text);
	if (found === null) return null;
	const [, month, day, hour, minute, half] = found;
	const hours = (Number(hour) % 12) + (half!.toLowerCase() === "pm" ? 12 : 0);
	const minutes = Number(minute ?? "0");
	const today = new Date(now);
	if (month === undefined) {
		const at = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), hours, minutes);
		return at < now ? at + DAY_MS : at;
	}
	const index = MONTHS.indexOf(month.toLowerCase());
	if (index === -1) return null;
	const at = Date.UTC(today.getUTCFullYear(), index, Number(day), hours, minutes);
	return at < now ? Date.UTC(today.getUTCFullYear() + 1, index, Number(day), hours, minutes) : at;
};

const textsOf = (rows: readonly ConversationTranscriptRow[]): string[] => {
	const texts: string[] = [];
	for (const { item } of [...rows].reverse()) {
		if (item.role === "user") break;
		for (const part of [...item.parts].reverse()) if (part.kind === "text" || part.kind === "note") texts.push(part.text);
	}
	return texts;
};

/** The limit a turn ended on, read from the last turn's own words with Tend's recognizer. */
export const limitEndOf = (rows: readonly ConversationTranscriptRow[], kindOf: LimitKindOf, now: number): LimitEnd | null => {
	for (const text of textsOf(rows)) {
		const kind = kindOf(text);
		if (kind !== undefined) return { kind, until: resetAtOf(text, now) };
	}
	return null;
};

const clockOf = (at: number): string => {
	const time = new Date(at);
	return `${String(time.getUTCHours()).padStart(2, "0")}:${String(time.getUTCMinutes()).padStart(2, "0")} UTC`;
};

/** How the Safety page names a route a limit took down, e.g. "individual spend limit, back Nov 15 11:00 UTC". */
export const limitWordsOf = (limit: LimitEnd, retryAt: number): string => {
	if (limit.until === null) return `${limit.kind}, tried again at ${clockOf(retryAt)}`;
	const at = new Date(limit.until);
	return `${limit.kind}, back ${MONTH_WORDS[at.getUTCMonth()]!} ${String(at.getUTCDate())} ${clockOf(limit.until)}`;
};
