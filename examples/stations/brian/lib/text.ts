/**
 * The words every station says the same way: a clipped line, a clock face, a
 * goal's title, a counted noun and the boundary at which an age turns from
 * hours into days.
 */

/** Text cut to fit, ending in an ellipsis when it had to be cut. */
export const clip = (text: string, limit: number): string =>
	text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;

/** Text on one line: every run of whitespace one space, none at the ends. */
export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A moment as a clock face in UTC, saying so: the daemon that writes it
 *  keeps UTC while the person reads it on a laptop hours behind, and an
 *  unlabelled face would read there as a wait of hours. */
export const clockOf = (at: number): string => `${new Date(at).toISOString().slice(11, 16)} UTC`;

/** A goal's first line: what a display name wears and what a row clips,
 *  never the brief that may follow it. */
export const goalTitle = (goal: string): string => goal.split("\n", 1)[0]!;

/** `3 monitors` · `1 monitor` · `2 entries` — the count and its noun, the
 *  plural spelled only where an `s` does not make it. */
export const countWord = (count: number, one: string, many = `${one}s`): string =>
	`${count} ${count === 1 ? one : many}`;

/** The shared boundary at which rows show days instead of hours. */
export const DAYS_FROM_HOURS = 24;

/** The age a Worker row prints beside its state. */
export const ageOf = (iso: string | null, now: number): string => {
	if (iso === null) return "";
	const then = Date.parse(iso);
	if (Number.isNaN(then)) return "";
	const minutes = Math.max(0, Math.round((now - then) / 60_000));
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < DAYS_FROM_HOURS) return `${hours}h`;
	return `${Math.max(1, Math.round(hours / 24))}d`;
};
