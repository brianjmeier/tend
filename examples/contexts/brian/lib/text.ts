/**
 * The words every context says the same way: a clipped line, a goal's title,
 * a counted noun and the boundary at which an age turns from hours into days.
 */

/** Text cut to fit, ending in an ellipsis when it had to be cut. */
export const clip = (text: string, limit: number): string =>
	text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;

/** A goal's first line: what a display name wears and what a row clips,
 *  never the brief that may follow it. */
export const goalTitle = (goal: string): string => goal.split("\n", 1)[0]!;

/** `3 monitors` · `1 monitor` · `2 entries` — the count and its noun, the
 *  plural spelled only where an `s` does not make it. */
export const countWord = (count: number, one: string, many = `${one}s`): string =>
	`${count} ${count === 1 ? one : many}`;

/** The shared boundary at which rows show days instead of hours. */
export const DAYS_FROM_HOURS = 24;
